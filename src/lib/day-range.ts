// Days, hours and clock times as the person reading the admin panel sees them.
//
// The panel used three clocks at once: the "Updated" time was the reader's,
// the recent activity list was the server's, and the chart was in UTC. In Sri
// Lanka that made an event from a minute ago read as four and a half hours
// old, which looked like a stale cache. Everything now goes through here with
// one time zone, the browser's own, kept in a cookie.
//
// No relative imports, so the tests can load this file on its own.

/** Set by the panel in the browser, read when a page is made. */
export const TZ_COOKIE = "admin-tz";

export const FALLBACK_TZ = "UTC";

/** The time zone if it is a real one, UTC otherwise. */
export function timeZoneFrom(value: string | undefined | null): string {
  if (!value || value.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(value)) return FALLBACK_TZ;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return FALLBACK_TZ;
  }
}

/** The periods the panel can show, in calendar days ending today. */
export const RANGE_DAYS = [1, 7, 28, 90] as const;
export type RangeDays = (typeof RANGE_DAYS)[number];
export const DEFAULT_RANGE: RangeDays = 7;

/** Reads ?range=1d, 7d, 28d or 90d. Anything else is the default. */
export function rangeFrom(value: unknown): RangeDays {
  const raw = Array.isArray(value) ? value[0] : value;
  const m = typeof raw === "string" ? /^(\d+)d$/.exec(raw) : null;
  const days = m ? Number(m[1]) : NaN;
  return (RANGE_DAYS as readonly number[]).includes(days) ? (days as RangeDays) : DEFAULT_RANGE;
}

const partsCache = new Map<string, Intl.DateTimeFormat>();

function partsFormat(tz: string): Intl.DateTimeFormat {
  let f = partsCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    partsCache.set(tz, f);
  }
  return f;
}

type Civil = { y: number; m: number; d: number; h: number; min: number; s: number };

function civil(ms: number, tz: string): Civil {
  const get: Record<string, number> = {};
  for (const p of partsFormat(tz).formatToParts(ms)) get[p.type] = Number(p.value);
  return { y: get.year!, m: get.month!, d: get.day!, h: get.hour!, min: get.minute!, s: get.second! };
}

/** How far the zone's clock is ahead of UTC at that moment, in ms. */
function offsetAt(ms: number, tz: string): number {
  const c = civil(ms, tz);
  return Date.UTC(c.y, c.m - 1, c.d, c.h, c.min, c.s) - Math.floor(ms / 1000) * 1000;
}

/** The moment a calendar date begins in the zone. Day 0 or 32 rolls over. */
function startOfDate(y: number, m: number, d: number, tz: string): number {
  const wall = Date.UTC(y, m - 1, d);
  // The offset is needed at the answer, which is not known yet. Twice is
  // enough: the first guess is within a clock change of the right moment.
  let at = wall - offsetAt(wall, tz);
  at = wall - offsetAt(at, tz);
  return at;
}

/** Midnight at the start of the day that is `back` days before the one `ms` is in. */
export function dayStart(ms: number, tz: string, back = 0): number {
  const c = civil(ms, tz);
  return startOfDate(c.y, c.m, c.d - back, tz);
}

export type Bucket = { start: number; end: number };

export type Period = {
  days: RangeDays;
  tz: string;
  /** When the period begins: midnight at the start of its first day. */
  since: number;
  now: number;
  /**
   * The stretch it is compared with: the same number of days before it, up to
   * the same time of day, so half of today is held against half of yesterday.
   */
  previous: Bucket;
  /** An hour each for one day, a day each otherwise, oldest first. */
  buckets: Bucket[];
};

export function periodOf(days: RangeDays, tz: string, now: number): Period {
  const since = dayStart(now, tz, days - 1);
  const buckets: Bucket[] = [];
  if (days === 1) {
    const end = dayStart(now, tz, -1);
    for (let t = since; t < end; t += 3_600_000) buckets.push({ start: t, end: Math.min(end, t + 3_600_000) });
  } else {
    for (let back = days - 1; back >= 0; back--) {
      buckets.push({ start: dayStart(now, tz, back), end: dayStart(now, tz, back - 1) });
    }
  }
  const previousStart = dayStart(now, tz, 2 * days - 1);
  return {
    days,
    tz,
    since,
    now,
    previous: { start: previousStart, end: Math.min(since, previousStart + (now - since)) },
    buckets,
  };
}

function formatter(options: Intl.DateTimeFormatOptions): (ms: number, tz: string) => string {
  const cache = new Map<string, Intl.DateTimeFormat>();
  return (ms, tz) => {
    let f = cache.get(tz);
    if (!f) {
      f = new Intl.DateTimeFormat("en-US", { ...options, timeZone: tz });
      cache.set(tz, f);
    }
    // Newer Node versions put a narrow space before AM and PM that some fonts
    // draw as a box.
    return f.format(ms).replace(/\u202f/g, " ");
  };
}

/** "9:41 PM" */
export const clockTime = formatter({ hour: "numeric", minute: "2-digit" });
/** "9 PM" */
export const hourLabel = formatter({ hour: "numeric" });
/** "Dec 24" */
export const dayLabel = formatter({ month: "short", day: "numeric" });
/** "Thu, Dec 24" */
export const weekdayLabel = formatter({ weekday: "short", month: "short", day: "numeric" });

/** "9:41 PM" today, "Dec 23, 9:41 PM" before that. */
export function whenLabel(ms: number, tz: string, now: number): string {
  return ms >= dayStart(now, tz) ? clockTime(ms, tz) : `${dayLabel(ms, tz)}, ${clockTime(ms, tz)}`;
}

/** "2026-12-24", for files. */
export function isoDay(ms: number, tz: string): string {
  const c = civil(ms, tz);
  return `${c.y}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`;
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago" */
export function agoLabel(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "just now";
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"} ago`;
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return unit(min, "minute");
  const h = Math.round(min / 60);
  if (h < 36) return unit(h, "hour");
  return unit(Math.round(h / 24), "day");
}
