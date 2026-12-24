// The admin panel's days and clock times, in the reader's own time zone.
//
// Run: node --test test/day-range.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";

const d = await import("../src/lib/day-range.ts");
const at = (iso) => Date.parse(iso);
const iso = (ms) => new Date(ms).toISOString();

test("a day starts at midnight where the reader is, not in UTC", () => {
  // 20:00 UTC on the 24th is already 01:30 on the 25th in Colombo.
  const now = at("2026-12-24T20:00:00Z");
  assert.equal(iso(d.dayStart(now, "Asia/Colombo")), "2026-12-24T18:30:00.000Z");
  assert.equal(iso(d.dayStart(now, "UTC")), "2026-12-24T00:00:00.000Z");
  assert.equal(iso(d.dayStart(now, "America/New_York")), "2026-12-24T05:00:00.000Z");
  assert.equal(iso(d.dayStart(now, "Asia/Colombo", 1)), "2026-12-23T18:30:00.000Z");
});

test("days are right across a clock change", () => {
  // Paris went from summer to winter time on 25 October 2026: a 25 hour day.
  const now = at("2026-10-26T12:00:00Z");
  const start = d.dayStart(now, "Europe/Paris", 1);
  assert.equal(iso(start), "2026-10-24T22:00:00.000Z");
  assert.equal(d.dayStart(now, "Europe/Paris") - start, 25 * 3_600_000);
  // And 23 hours in spring.
  const spring = at("2026-03-30T12:00:00Z");
  assert.equal(d.dayStart(spring, "Europe/Paris") - d.dayStart(spring, "Europe/Paris", 1), 23 * 3_600_000);
});

test("today is by the hour, longer periods by the day, with no gaps", () => {
  const now = at("2026-12-24T15:41:00Z");
  for (const tz of ["Asia/Colombo", "UTC", "America/Los_Angeles"]) {
    const today = d.periodOf(1, tz, now);
    assert.equal(today.buckets.length, 24);
    for (const days of [7, 28, 90]) {
      const p = d.periodOf(days, tz, now);
      assert.equal(p.buckets.length, days);
      assert.equal(p.buckets[0].start, p.since);
      p.buckets.slice(1).forEach((b, i) => assert.equal(b.start, p.buckets[i].end, `${tz} ${days} day ${i}`));
      const last = p.buckets.at(-1);
      assert.ok(last.start <= now && now < last.end, "today is the last bar");
    }
  }
});

test("a period is held against the same stretch before it, up to the same time of day", () => {
  const now = at("2026-12-24T15:00:00Z");
  const today = d.periodOf(1, "UTC", now);
  assert.equal(iso(today.previous.start), "2026-12-23T00:00:00.000Z");
  assert.equal(iso(today.previous.end), "2026-12-23T15:00:00.000Z");
  const week = d.periodOf(7, "UTC", now);
  assert.equal(iso(week.since), "2026-12-18T00:00:00.000Z");
  assert.equal(iso(week.previous.start), "2026-12-11T00:00:00.000Z");
  assert.equal(iso(week.previous.end), "2026-12-17T15:00:00.000Z");
});

test("only a real time zone is used, anything else is UTC", () => {
  assert.equal(d.timeZoneFrom("Asia/Colombo"), "Asia/Colombo");
  for (const bad of [undefined, null, "", "Mars/Base", "<script>", "a".repeat(80), "Asia/Colombo; x"]) {
    assert.equal(d.timeZoneFrom(bad), "UTC", String(bad));
  }
});

test("the switch reads 1d, 7d, 28d and 90d, and anything else as 7 days", () => {
  assert.equal(d.rangeFrom("1d"), 1);
  assert.equal(d.rangeFrom("7d"), 7);
  assert.equal(d.rangeFrom("28d"), 28);
  assert.equal(d.rangeFrom("90d"), 90);
  assert.equal(d.rangeFrom(["28d", "1d"]), 28, "a repeated parameter uses the first");
  for (const bad of [undefined, "", "30d", "7", "d", "-1d", "1d;", 7, null]) {
    assert.equal(d.rangeFrom(bad), 7, String(bad));
  }
});

test("clock times are the reader's", () => {
  const t = at("2026-12-24T15:40:00Z");
  assert.equal(d.clockTime(t, "Asia/Colombo"), "9:10 PM");
  assert.equal(d.clockTime(t, "Europe/Paris"), "4:40 PM");
  const now = at("2026-12-24T19:00:00Z"); // already the 25th in Colombo
  assert.equal(d.whenLabel(t, "Asia/Colombo", now), "Dec 24, 9:10 PM");
  assert.equal(d.whenLabel(t, "UTC", now), "3:40 PM");
  assert.equal(d.isoDay(now, "Asia/Colombo"), "2026-12-25");
});

test("ages read as a person would say them", () => {
  const now = 1_000_000_000_000;
  assert.equal(d.agoLabel(now - 5_000, now), "just now");
  assert.equal(d.agoLabel(now + 5_000, now), "just now", "a clock a little ahead is not the future");
  assert.equal(d.agoLabel(now - 60_000, now), "1 minute ago");
  assert.equal(d.agoLabel(now - 12 * 60_000, now), "12 minutes ago");
  assert.equal(d.agoLabel(now - 3 * 3_600_000, now), "3 hours ago");
  assert.equal(d.agoLabel(now - 3 * 86_400_000, now), "3 days ago");
});
