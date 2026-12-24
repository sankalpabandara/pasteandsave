// The download status: which failures count against a site, how a state is
// reached, and (when a server is running) the page, the JSON and the Markdown.
//
// Run the unit tests:   node --test test/status.test.mjs
// Run the live checks:  BASE_URL=http://127.0.0.1:3020 node --test test/status.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  CODE_MEANING,
  FAILING_BELOW,
  LINK_CODES,
  MIN_CHECKS,
  MIN_DAY_CHECKS,
  PLATFORMS,
  SERVICE_CODES,
  WORKING_AT,
  buildHealth,
  combinedState,
  diffStates,
  failureKind,
  platformOfExtractor,
  platformOfHost,
  stateFor,
} from "../src/lib/platform-health.ts";
import { formatAgo, formatChecked, pct, toolPageFor } from "../src/lib/status-text.ts";
import { FACTS } from "../src/content/facts.ts";
import { KNOWN_CODES, isOurs } from "../src/lib/failure-reasons.ts";

const read = (p) => fs.readFileSync(path.join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");
const NOW = Date.parse("2026-12-11T12:00:00Z");
const HOUR = 3600e3;
const DAY = 24 * HOUR;

/** n lookup events for a host, spread over the last `spanHours` hours. */
function lookups(n, { ok, site, host, code, spanHours = 100 }) {
  return Array.from({ length: n }, (_, i) => ({
    t: NOW - Math.floor(((i + 0.5) / n) * spanHours * HOUR),
    type: "lookup",
    ok,
    site,
    host,
    code,
  }));
}

// ---------------------------------------------------------------------------
// What counts against a site

test("failures caused by the link are not counted against a site", () => {
  for (const c of ["UNSUPPORTED_SITE", "MEDIA_REMOVED", "PRIVATE", "LOGIN_REQUIRED", "AGE_RESTRICTED", "GEO_BLOCKED", "DRM_PROTECTED", "NOT_MEDIA", "SHARE_LINK_DEAD"]) {
    assert.equal(failureKind(c), "link", c);
  }
});

test("failures caused by the service or the site count against it", () => {
  for (const c of ["UPSTREAM_BLOCKED", "UNKNOWN", "RELAY_DOWN", "EXTRACTOR_TIMEOUT", "BUSY", "NO_FORMATS", "SITE_UNAVAILABLE_HERE"]) {
    assert.equal(failureKind(c), "service", c);
  }
});

test("a code nobody has seen before counts against the site rather than hiding", () => {
  assert.equal(failureKind("SOMETHING_NEW"), "service");
  assert.equal(failureKind(undefined), "service");
  assert.equal(failureKind(""), "service");
  assert.equal(failureKind("media_removed"), "link", "codes are compared in upper case");
});

test("every failure the panel calls the link's own is one here too", () => {
  const links = KNOWN_CODES.filter((c) => !isOurs(c));
  assert.ok(links.length >= 15, "the list was read");
  for (const c of links) assert.equal(failureKind(c), "link", c);
});

test("no code is in both lists, and every service code has a plain meaning", () => {
  for (const c of SERVICE_CODES) assert.ok(!LINK_CODES.has(c), `${c} is in both lists`);
  for (const c of SERVICE_CODES) assert.ok(CODE_MEANING[c], `${c} has no plain meaning`);
});

// ---------------------------------------------------------------------------
// Which site a link belongs to

test("hosts map to the right site, and look alikes do not", () => {
  assert.equal(platformOfHost("youtube.com")?.slug, "youtube");
  assert.equal(platformOfHost("www.youtube.com")?.slug, "youtube");
  assert.equal(platformOfHost("m.youtube.com")?.slug, "youtube");
  assert.equal(platformOfHost("youtu.be")?.slug, "youtube");
  assert.equal(platformOfHost("vt.tiktok.com")?.slug, "tiktok");
  assert.equal(platformOfHost("fb.watch")?.slug, "facebook");
  assert.equal(platformOfHost("x.com")?.slug, "x");
  assert.equal(platformOfHost("twitter.com")?.slug, "x");
  assert.equal(platformOfHost("player.vimeo.com")?.slug, "vimeo");
  assert.equal(platformOfHost("notyoutube.com"), null);
  assert.equal(platformOfHost("youtube.com.evil.example"), null);
  assert.equal(platformOfHost("example.com"), null);
  assert.equal(platformOfHost(undefined), null);
  assert.equal(platformOfHost(""), null);
});

test("the downloader's own names map to the right site", () => {
  assert.equal(platformOfExtractor("Youtube")?.slug, "youtube");
  assert.equal(platformOfExtractor("YoutubeTab")?.slug, "youtube");
  assert.equal(platformOfExtractor("TikTok")?.slug, "tiktok");
  assert.equal(platformOfExtractor("Twitter")?.slug, "x");
  assert.equal(platformOfExtractor("TwitchClips")?.slug, "twitch");
  assert.equal(platformOfExtractor("Soundcloud")?.slug, "soundcloud");
  assert.equal(platformOfExtractor("SpankBang"), null);
  assert.equal(platformOfExtractor("playlist"), null);
  assert.equal(platformOfExtractor(undefined), null);
});

test("every site in the list has a downloader page to link to or is deliberately without one", () => {
  const withoutPage = PLATFORMS.filter((p) => !toolPageFor(p.slug)).map((p) => p.slug);
  assert.deepEqual(withoutPage, ["twitch"]);
});

// ---------------------------------------------------------------------------
// Reaching a state

test("a state needs enough checks, and the thresholds are where they are documented", () => {
  assert.equal(stateFor(19, 19), "no-data");
  assert.equal(stateFor(MIN_CHECKS, MIN_CHECKS), "working");
  assert.equal(stateFor(85, 100), "working");
  assert.equal(stateFor(84, 100), "some-failures");
  assert.equal(stateFor(60, 100), "some-failures");
  assert.equal(stateFor(59, 100), "mostly-failing");
  assert.equal(WORKING_AT, 0.85);
  assert.equal(FAILING_BELOW, 0.6);
  assert.equal(MIN_CHECKS, 20);
});

test("a bad day lowers the state before the week does, but a thin day cannot", () => {
  assert.equal(combinedState("working", 4, 12), "mostly-failing");
  assert.equal(combinedState("working", 9, 12), "some-failures");
  assert.equal(combinedState("working", 2, MIN_DAY_CHECKS - 1), "working");
  assert.equal(combinedState("mostly-failing", 12, 12), "mostly-failing", "a good day does not lift a bad week");
  assert.equal(combinedState("no-data", 12, 12), "no-data", "a good day cannot invent a status");
});

test("the rate counts successes against successes plus service failures only", () => {
  const events = [
    ...lookups(30, { ok: true, site: "Youtube" }),
    ...lookups(3, { ok: false, host: "youtube.com", code: "UPSTREAM_BLOCKED" }),
    ...lookups(40, { ok: false, host: "youtube.com", code: "UNSUPPORTED_SITE" }),
  ];
  const yt = buildHealth(events, NOW).platforms.find((p) => p.slug === "youtube");
  assert.equal(yt.week.ok, 30);
  assert.equal(yt.week.serviceFailures, 3);
  assert.equal(yt.week.linkFailures, 40, "link problems are listed apart");
  assert.equal(yt.week.counted, 33);
  assert.ok(Math.abs(yt.week.rate - 30 / 33) < 1e-9);
  assert.equal(yt.state, "working", "40 bad links must not make YouTube look broken");
  assert.equal(yt.topServiceCode, "UPSTREAM_BLOCKED");
});

test("too few checks gives no status, whatever they say", () => {
  const events = lookups(MIN_CHECKS - 1, { ok: false, host: "tiktok.com", code: "UNKNOWN" });
  const t = buildHealth(events, NOW).platforms.find((p) => p.slug === "tiktok");
  assert.equal(t.state, "no-data");
});

test("old events, future events and other event types are ignored", () => {
  const events = [
    ...lookups(30, { ok: true, site: "TikTok" }).map((e) => ({ ...e, t: e.t - 8 * DAY })),
    ...lookups(30, { ok: true, site: "TikTok" }).map((e) => ({ ...e, t: NOW + HOUR })),
    ...lookups(30, { ok: true, site: "TikTok" }).map((e) => ({ ...e, type: "download" })),
    { type: "lookup", ok: true, site: "TikTok" },
    { t: Number.NaN, type: "lookup", ok: true, site: "TikTok" },
  ];
  const t = buildHealth(events, NOW).platforms.find((p) => p.slug === "tiktok");
  assert.equal(t.week.counted, 0);
  assert.equal(t.lastOkAt, null);
});

test("a site that breaks today shows it before the week catches up", () => {
  const events = [
    ...lookups(120, { ok: true, site: "Facebook", spanHours: 150 }).filter((e) => NOW - e.t > DAY),
    ...lookups(6, { ok: true, site: "Facebook", spanHours: 20 }),
    ...lookups(14, { ok: false, host: "facebook.com", code: "UPSTREAM_BLOCKED", spanHours: 20 }),
  ];
  const fb = buildHealth(events, NOW).platforms.find((p) => p.slug === "facebook");
  assert.ok(fb.week.rate > WORKING_AT, "the week still looks fine");
  assert.equal(fb.day.counted, 20);
  assert.equal(fb.state, "mostly-failing");
});

test("only the listed mainstream sites ever get a row", () => {
  const events = [
    ...lookups(50, { ok: true, site: "SpankBang" }),
    ...lookups(50, { ok: false, host: "tellyhd.cl", code: "UNSUPPORTED_SITE" }),
    ...lookups(50, { ok: false, host: "pornhub.com", code: "UPSTREAM_BLOCKED" }),
  ];
  const report = buildHealth(events, NOW);
  assert.deepEqual(
    report.platforms.map((p) => p.slug),
    PLATFORMS.map((p) => p.slug),
  );
  const text = JSON.stringify(report);
  for (const secret of ["tellyhd", "pornhub", "SpankBang"]) assert.ok(!text.includes(secret), secret);
});

test("the report records the lastest successful check and how far back the data goes", () => {
  const events = lookups(25, { ok: true, site: "Instagram", spanHours: 100 });
  const report = buildHealth(events, NOW);
  const ig = report.platforms.find((p) => p.slug === "instagram");
  assert.equal(ig.lastOkAt, Math.max(...events.map((e) => e.t)));
  assert.equal(report.dataFrom, Math.min(...events.map((e) => e.t)));
});

test("state changes are found, and a first run announces nothing", () => {
  const report = buildHealth(lookups(25, { ok: true, site: "Instagram" }), NOW);
  assert.deepEqual(diffStates({}, report), []);
  const changes = diffStates({ instagram: "some-failures", tiktok: "no-data" }, report);
  assert.equal(changes.length, 1);
  assert.deepEqual(
    { slug: changes[0].slug, from: changes[0].from, to: changes[0].to },
    { slug: "instagram", from: "some-failures", to: "working" },
  );
});

// ---------------------------------------------------------------------------
// Words

test("times read plainly and in UTC", () => {
  assert.equal(formatChecked(NOW), "11 Dec 2026, 12:00 UTC");
  assert.equal(formatAgo(NOW, NOW - 30e3), "Just now");
  assert.equal(formatAgo(NOW, NOW - 5 * 60e3), "5 minutes ago");
  assert.equal(formatAgo(NOW, NOW - 3 * HOUR), "3 hours ago");
  assert.equal(formatAgo(NOW, NOW - 3 * DAY), "3 days ago");
  assert.equal(pct(0.884), "88%");
  assert.equal(pct(0.999), "99%", "a site is never rounded up to better than it is");
  assert.equal(pct(null), "No checks");
});

test("the page uses no green and no pill badges", () => {
  const page = read("src/app/status/page.tsx");
  assert.ok(!/green|teal|emerald|sage|lime/i.test(page), "green is never used on a site");
  assert.ok(!/rounded-full/.test(page), "no pill badges");
});

test("the status method fact states the numbers the code uses", () => {
  const f = FACTS.find((x) => x.id === "status-method");
  assert.ok(f, "status-method fact exists");
  assert.match(f.statement, new RegExp(`\\b${MIN_CHECKS}\\b`));
  assert.match(f.statement, /7 days/);
  assert.equal(f.source, "https://pasteandsave.com/status");
});

test("the status page is wired into the agent view, the sitemap and robots", () => {
  // The one list the agent view, the SEO crawler and IndexNow all read.
  assert.match(read("src/lib/site-paths.ts"), /"\/status",/);
  assert.match(read("src/app/sitemap.ts"), /path: "\/status"/);
  assert.match(read("src/app/robots.ts"), /"\/api\/status"/);
  assert.match(read("src/app/agent/[[...path]]/route.ts"), /path === "\/status"/);
});

// ---------------------------------------------------------------------------
// Against a running server

const BASE = process.env.BASE_URL;
const live = BASE ? test : test.skip;
const get = (p, headers = {}) => fetch(BASE + p, { headers, redirect: "manual" });

const BANNED = /\b(seamless|robust|leverage|elevate|unlock|empower|streamline|cutting.edge|revolutionis|delve|tapestry|game.changer)/i;
const stripTags = (h) => h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");

live("/api/status is public JSON with every site, open CORS and a short cache", async () => {
  const res = await get("/api/status");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /application\/json/);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.match(res.headers.get("cache-control"), /public, max-age=300/);
  const body = await res.json();
  assert.deepEqual(
    body.platforms.map((p) => p.slug),
    PLATFORMS.map((p) => p.slug),
  );
  for (const p of body.platforms) {
    assert.ok(["working", "some-failures", "mostly-failing", "no-data"].includes(p.state), p.slug);
    assert.ok(Number.isInteger(p.checks7d) && p.checks7d >= 0);
    assert.ok(p.successRate7d === null || (p.successRate7d >= 0 && p.successRate7d <= 1));
    if (p.state === "no-data") assert.ok(p.checks7d < MIN_CHECKS);
  }
  assert.equal(body.humanPage, "https://pasteandsave.com/status");
  assert.equal(body.method.minimumChecks, MIN_CHECKS);
});

live("/api/status answers a preflight and shows nothing but aggregates", async () => {
  const pre = await fetch(BASE + "/api/status", { method: "OPTIONS" });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), "*");
  const text = JSON.stringify(await (await get("/api/status")).json());
  assert.ok(!/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(text), "no IP address");
  assert.ok(!/https?:\/\/(?!pasteandsave\.com)/.test(text), "no outside link");
});

live("/status is a real page with a row for every site and no banned words or dashes", async () => {
  const res = await get("/status");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  const html = await res.text();
  for (const p of PLATFORMS) assert.ok(html.includes(p.name.replace("(", "(")), p.name);
  assert.match(html, /rel="alternate" type="text\/markdown"/);
  const text = stripTags(html);
  assert.ok(!/[–—]/.test(text), "no em or en dashes in the page text");
  assert.ok(!BANNED.test(text), "no stock words");
});

live("/agent/status and Accept negotiation give the same Markdown table", async () => {
  const direct = await get("/agent/status");
  assert.equal(direct.status, 200);
  assert.match(direct.headers.get("content-type"), /text\/markdown/);
  assert.match(direct.headers.get("link") ?? "", /<https:\/\/pasteandsave\.com\/status>; rel="canonical"/);
  const md = await direct.text();
  assert.match(md, /^# Is PasteAndSave working today\?/);
  assert.match(md, /\| Site \| Status \|/);
  assert.ok(!/[–—]/.test(md) && !BANNED.test(md));
  for (const p of PLATFORMS) assert.ok(md.includes(p.name), p.name);

  const negotiated = await get("/status", { Accept: "text/markdown" });
  assert.equal(negotiated.status, 200);
  assert.match(negotiated.headers.get("content-type"), /text\/markdown/);
  assert.match(negotiated.headers.get("vary") ?? "", /accept/i);
  const again = await negotiated.text();
  assert.equal(again.split("\n")[0], md.split("\n")[0]);
});

live("/status is in the sitemap once, and the agent index lists it", async () => {
  const sm = await (await get("/sitemap.xml")).text();
  assert.equal(sm.split("https://pasteandsave.com/status<").length - 1, 1);
  const home = await (await get("/agent")).text();
  assert.match(home, /api\/status/);
});
