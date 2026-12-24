import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

// First-party analytics. Events are appended to a JSON-lines file so the admin
// dashboard has real numbers even without Google Analytics. No cookies, no IPs,
// no personal data is stored, only what was done and when.
//
// This file writes and reads them. What the admin panel makes of them is in
// admin-stats.ts.
//
// No relative imports, so the tests can load this file on its own.

const DATA_DIR = path.join(process.cwd(), "data");
const EVENTS_FILE = path.join(DATA_DIR, "events.jsonl");

// How long events are kept. The panel's longest period is 90 days, held
// against the 90 before it, so a little more than twice that.
//
// It used to be a size, 8 MB, past which only the newest 50,000 lines were
// kept: at December's traffic that is about seven weeks, so the first trim
// would have thrown away half of what the longer periods need.
const KEEP_MS = 190 * 24 * 60 * 60 * 1000;
// Only once this much more than KEEP_MS has built up, so the file is rewritten
// about once a week and not on every check.
const TRIM_SLACK_MS = 7 * 24 * 60 * 60 * 1000;
// A stop for a flood of events, well past what 190 real days come to (74,000
// events are 5 MB). Beyond it the newest half is kept, whatever its age.
const MAX_EVENTS_BYTES = 64 * 1024 * 1024;
let appendsSinceCheck = 0;

export type EventType = "pageview" | "lookup" | "download" | "result" | "review";

export type AnalyticsEvent = {
  t: number;
  /**
   * "download" is written when a download starts and "result" when it ends,
   * one each. Results began on 2026-12-24; before that nothing recorded
   * whether a download worked or how big it was.
   */
  type: EventType;
  site?: string;
  mode?: "video" | "audio";
  ok?: boolean;
  path?: string;
  /** External referrer hostname, only set when the visit came from another site. */
  ref?: string;
  /**
   * The site a lookup was for, when it failed.
   *
   * Successes record the extractor's own name; failures had no extractor to ask,
   * so this is the hostname. Kept in a separate field rather than folded into
   * site, so the two are never mixed in one count. Without it a failure is just
   * a tally with no platform attached, which is why TikTok could break for weeks
   * while the dashboard showed only that "some lookups failed".
   */
  host?: string;
  /** Which kind of failure, so the common ones can be told apart at a glance. */
  code?: string;
  /**
   * Whether this download's site is one that refuses the server's own address.
   * Not a promise that a connection was used: the site may have answered
   * direct. A result's moved field says what really happened.
   */
  proxied?: boolean;
  /** The Trustpilot prompt: shown, opened or closed (see src/lib/review.ts). */
  action?: string;
  /** A result: the way the last attempt went out (see traffic.ts). */
  route?: string;
  /** A result: bytes really fetched by each route, every attempt included. */
  moved?: Record<string, number>;
  /** A result: how long it took, from asking to a finished file. */
  ms?: number;
  /** A result: how many times the file was started. 1 is a clean run. */
  tries?: number;
};

let dirReady = false;
function ensureDir() {
  if (dirReady) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  dirReady = true;
}

/** When the oldest event on file happened, from the first line alone. */
async function firstEventAt(): Promise<number | null> {
  const file = await fsp.open(EVENTS_FILE, "r");
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(4096), 0, 4096, 0);
    const line = buffer.toString("utf8", 0, bytesRead).split("\n")[0] ?? "";
    const t = Number(/"t":\s*(\d+)/.exec(line)?.[1]);
    return Number.isFinite(t) ? t : null;
  } finally {
    await file.close();
  }
}

async function trimIfDue(now: number): Promise<void> {
  try {
    const { size } = await fsp.stat(EVENTS_FILE);
    const first = await firstEventAt();
    const tooOld = first !== null && first < now - KEEP_MS - TRIM_SLACK_MS;
    const tooBig = size > MAX_EVENTS_BYTES;
    if (!tooOld && !tooBig) return;
    const lines = (await fsp.readFile(EVENTS_FILE, "utf8")).split("\n").filter(Boolean);
    const cutoff = now - KEEP_MS;
    let kept = lines.filter((line) => {
      const t = Number(/"t":\s*(\d+)/.exec(line)?.[1]);
      return Number.isFinite(t) && t >= cutoff;
    });
    if (tooBig) kept = kept.slice(-Math.ceil(lines.length / 2));
    // Written beside it and moved into place, so a restart half way through
    // leaves the old file whole rather than a new one cut short.
    const next = `${EVENTS_FILE}.next`;
    await fsp.writeFile(next, kept.length ? kept.join("\n") + "\n" : "", "utf8");
    await fsp.rename(next, EVENTS_FILE);
  } catch {
    // best effort
  }
}

// One write at a time, in order. A trim reads the whole file and puts a new
// one in its place, and an event appended in between went missing.
let writes: Promise<void> = Promise.resolve();

export function logEvent(ev: Omit<AnalyticsEvent, "t">): Promise<void> {
  const line = JSON.stringify({ t: Date.now(), ...ev }) + "\n";
  writes = writes.then(async () => {
    try {
      ensureDir();
      await fsp.appendFile(EVENTS_FILE, line, "utf8");
      // Only looked at every so often, to spare most events the extra reads.
      if (appendsSinceCheck++ >= 500) {
        appendsSinceCheck = 0;
        await trimIfDue(Date.now());
      }
    } catch {
      // Analytics must never break a user request.
    }
  });
  return writes;
}

/** Tests only: trim now, as if the check had come round. */
export function trimEvents(now: number): Promise<void> {
  writes = writes.then(() => trimIfDue(now));
  return writes;
}

// What has been read so far. The panel refreshes itself, and reading 5 MB of
// JSON from the start took 150 ms of this one process each time, the same
// process that serves visitors. Only what was added since is read now.
type Loaded = {
  ino: number;
  offset: number;
  /** The last bytes read, looked for again next time (see load). */
  tail: Buffer;
  events: AnalyticsEvent[];
};
let loaded: Loaded | null = null;
let loading: Promise<Loaded> | null = null;
let forgetTimer: ReturnType<typeof setTimeout> | null = null;
// Long enough for somebody using the panel, short enough that the memory is
// given back once they stop.
const FORGET_AFTER_MS = 10 * 60 * 1000;

function parseInto(events: AnalyticsEvent[], text: string): void {
  for (const line of text.split("\n")) {
    if (!line) continue;
    try {
      const ev = JSON.parse(line) as AnalyticsEvent;
      if (ev && Number.isFinite(ev.t)) events.push(ev);
    } catch {
      // skip a corrupt line rather than fail the whole read
    }
  }
}

const fresh = (ino: number): Loaded => ({ ino, offset: 0, tail: Buffer.alloc(0), events: [] });

async function load(): Promise<Loaded> {
  const file = await fsp.open(EVENTS_FILE, "r");
  try {
    const { size, ino } = await file.stat();
    // A trim puts a different file there, and it is shorter: start again.
    let from = loaded && loaded.ino === ino && size >= loaded.offset ? loaded : fresh(ino);
    const read = async (at: number) => {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(size - at), 0, size - at, at);
      return buffer.subarray(0, bytesRead);
    };
    let bytes = await read(from.offset - from.tail.length);
    // A file put back from a copy keeps its place on the disk but not its
    // contents, and reading on from the old position mixed the two.
    if (!bytes.subarray(0, from.tail.length).equals(from.tail)) {
      from = fresh(ino);
      bytes = await read(0);
    }
    const added = bytes.subarray(from.tail.length);
    // Up to the last whole line. One still being written is left for next time.
    const whole = added.lastIndexOf(10) + 1;
    if (whole > 0) {
      parseInto(from.events, added.toString("utf8", 0, whole));
      from.offset += whole;
      // Copied, or it would keep everything read this time in memory.
      from.tail = Buffer.from(added.subarray(Math.max(0, whole - 256), whole));
    }
    return from;
  } finally {
    await file.close();
  }
}

/** The latest events on file, oldest first. */
export async function readEvents(maxLines = 1_000_000): Promise<AnalyticsEvent[]> {
  try {
    loading ??= load().finally(() => {
      loading = null;
    });
    loaded = await loading;
  } catch {
    loaded = null;
    return [];
  }
  if (forgetTimer) clearTimeout(forgetTimer);
  forgetTimer = setTimeout(() => {
    loaded = null;
  }, FORGET_AFTER_MS);
  forgetTimer.unref?.();
  // A copy, so nobody can change what the next reader gets.
  return loaded.events.slice(-maxLines);
}

export type Backlink = {
  domain: string;
  hits: number;
  firstSeen: number;
  lastSeen: number;
};

/**
 * Backlink discovery from first-party traffic: every pageview that arrived
 * with an external referrer is evidence of a live link to us somewhere on
 * that domain. Search engines and common portals are filtered out so the
 * list shows genuine referring sites, newest activity first.
 */
const SEARCH_ENGINE_HOSTS =
  /(^|\.)(google|bing|yahoo|duckduckgo|yandex|baidu|ecosia|brave|startpage|qwant)\./i;

export async function getBacklinks(): Promise<Backlink[]> {
  const events = await readEvents();
  const map = new Map<string, Backlink>();
  for (const ev of events) {
    if (ev.type !== "pageview" || !ev.ref) continue;
    if (SEARCH_ENGINE_HOSTS.test(ev.ref)) continue;
    const b = map.get(ev.ref);
    if (b) {
      b.hits++;
      b.lastSeen = Math.max(b.lastSeen, ev.t);
      b.firstSeen = Math.min(b.firstSeen, ev.t);
    } else {
      map.set(ev.ref, { domain: ev.ref, hits: 1, firstSeen: ev.t, lastSeen: ev.t });
    }
  }
  return [...map.values()].sort((a, b) => b.lastSeen - a.lastSeen).slice(0, 50);
}
