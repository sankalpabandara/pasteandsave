// Turns the event log into what the admin panel shows. Everything here is
// counting: no files, no clock, no network, so it can be tested on its own.
//
// Type-only imports, which the tests drop, so they can load this file alone.

import type { AnalyticsEvent } from "./analytics";
import type { Period } from "./day-range";

/** Whether a site is one we have a name for, so a link from it that fails is about the link. */
export function isNamedPlatform(host: string): boolean {
  return platformOf(host) !== host.toLowerCase().replace(/^(www|m|mobile)\./, "");
}

/** Names as the platforms write them, by yt-dlp's own name or by address. */
const PLATFORM_NAMES: [RegExp, string][] = [
  [/^youtube(tab|playlist|clip)?$|(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/, "YouTube"],
  [/^tiktok|(^|\.)tiktok\.com$/, "TikTok"],
  [/^(twitter|x)$|(^|\.)(twitter\.com|x\.com|t\.co)$/, "X (Twitter)"],
  [/^instagram|(^|\.)instagram\.com$/, "Instagram"],
  [/^facebook|(^|\.)(facebook\.com|fb\.watch|fb\.com)$/, "Facebook"],
  [/^pinterest|(^|\.)(pinterest\.[a-z.]+|pin\.it)$/, "Pinterest"],
  [/^threads|(^|\.)threads\.(net|com)$/, "Threads"],
  [/^reddit|(^|\.)(reddit\.com|redd\.it)$/, "Reddit"],
  [/^dailymotion|(^|\.)(dailymotion\.com|dai\.ly)$/, "Dailymotion"],
  [/^vimeo|(^|\.)vimeo\.com$/, "Vimeo"],
  [/^soundcloud|(^|\.)soundcloud\.com$/, "SoundCloud"],
  [/^linkedin|(^|\.)linkedin\.com$/, "LinkedIn"],
  [/^twitch|(^|\.)twitch\.tv$/, "Twitch"],
  [/^odnoklassniki$|(^|\.)ok\.ru$/, "OK.ru"],
  [/^vk|(^|\.)(vk\.com|vkvideo\.ru)$/, "VK"],
  [/^bili|(^|\.)(bilibili\.(com|tv)|b23\.tv)$/, "Bilibili"],
  [/^rutube|(^|\.)rutube\.ru$/, "Rutube"],
  [/^wikimedia|(^|\.)(wikimedia\.org|wikipedia\.org)$/, "Wikimedia"],
  [/^googledrive$|(^|\.)drive\.google\.com$/, "Google Drive"],
  [/^bing|(^|\.)bing\.com$/, "Bing"],
  [/^suno$|(^|\.)suno\.com$/, "Suno"],
  [/^telegram|(^|\.)(t\.me|telegram\.org)$/, "Telegram"],
  [/^kick(:|$)|(^|\.)kick\.com$/, "Kick"],
  [/^rumble|(^|\.)rumble\.com$/, "Rumble"],
  [/^xhamster|(^|\.)xhamster\d*\.[a-z]+$/, "xHamster"],
  [/^xvideos|(^|\.)xvideos\d*\.[a-z]+$/, "XVideos"],
  [/^xnxx|(^|\.)xnxx\.[a-z]+$/, "XNXX"],
  [/^pornhub|(^|\.)pornhub\.[a-z]+$/, "Pornhub"],
  [/^eporner|(^|\.)eporner\.com$/, "Eporner"],
  [/^spankbang|(^|\.)spankbang\.[a-z]+$/, "SpankBang"],
  [/^redgifs|(^|\.)redgifs\.com$/, "RedGifs"],
  [/^playlist$/, "Playlists"],
  [/^sticker upload$/, "Sticker maker uploads"],
];

const nameCache = new Map<string, string>();

/** One name per platform, whether the event has its name or its address. */
export function platformOf(raw: string): string {
  const key = raw.toLowerCase().replace(/^(www|m|mobile)\./, "");
  let name = nameCache.get(key);
  if (!name) {
    name = PLATFORM_NAMES.find(([re]) => re.test(key))?.[1] ?? (key.includes(".") ? key : raw);
    if (nameCache.size > 5000) nameCache.clear();
    nameCache.set(key, name);
  }
  return name;
}

export type SourceKind = "Search engines" | "AI assistants" | "Social and chat" | "Other sites";

const SOURCES: [SourceKind, RegExp][] = [
  [
    "AI assistants",
    /(^|\.)(chatgpt\.com|chat\.openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|copilot\.com|deepseek\.com|grok\.com|meta\.ai|poe\.com|you\.com|mistral\.ai)$/,
  ],
  [
    "Search engines",
    /(^|\.)(google|bing|yahoo|duckduckgo|yandex|baidu|ecosia|brave|startpage|qwant|naver|seznam|sogou|ask|aol)\.|googlequicksearchbox|(^|\.)ntp\.msn\.com$/,
  ],
  [
    "Social and chat",
    /(^|\.)(facebook|instagram|threads|twitter|x|t|tiktok|youtube|reddit|pinterest|linkedin|lnkd|whatsapp|telegram|discord|quora|vk|snapchat|messenger)\.(com|co|net|me|org|in|ru)$|^org\.telegram|^com\.(facebook|reddit|whatsapp|instagram|twitter|discord)/,
  ],
];

export function sourceOf(ref: string): SourceKind {
  const host = ref.toLowerCase();
  return SOURCES.find(([, re]) => re.test(host))?.[0] ?? "Other sites";
}

export type PlatformRow = {
  name: string;
  lookups: number;
  lookupsOk: number;
  /** Failures on our side, as opposed to a private or removed video. */
  ours: number;
  started: number;
  finished: number;
  failed: number;
  bytes: number;
};

export type ReasonRow = {
  code: string;
  count: number;
  /** The same reason in the stretch before. */
  before: number;
  sites: { name: string; count: number }[];
  last: number;
};

export type SiteFailureRow = { name: string; count: number; ours: number; topCode: string; last: number };

export type RouteRow = { route: string; downloads: number; finished: number; bytes: number; ms: number };

export type BucketRow = {
  start: number;
  end: number;
  pageviews: number;
  lookups: number;
  lookupsOk: number;
  started: number;
  finished: number;
  failed: number;
  bytes: Record<string, number>;
};

export type Counts = {
  pageviews: number;
  lookups: number;
  lookupsOk: number;
  started: number;
  finished: number;
  failed: number;
  bytes: number;
};

export type AdminStats = {
  period: Period;
  /** The oldest event on file, so a period reaching back past it can say so. */
  dataFrom: number | null;
  /** When results began to be recorded, or null when there are none yet. */
  resultsFrom: number | null;
  /** Downloads started since results are recorded, to hold results against. */
  startedSinceResults: number;
  now: Counts;
  before: Counts;
  audio: number;
  video: number;
  buckets: BucketRow[];
  platforms: PlatformRow[];
  pages: { path: string; count: number; before: number }[];
  sources: { kind: SourceKind | "Direct or unknown"; count: number; before: number; top: { host: string; count: number }[] }[];
  lookupReasons: ReasonRow[];
  downloadReasons: ReasonRow[];
  failingSites: SiteFailureRow[];
  /** Sites asked for that cannot be read, most asked for first. */
  wanted: { host: string; count: number; last: number }[];
  routes: RouteRow[];
  /** Finished or failed downloads that needed more than one start. */
  retried: number;
  /** How long a finished download took, the middle one, in ms. */
  medianMs: number | null;
  review: { shown: number; opened: number; closed: number };
  /** The newest events, whatever the period. */
  recent: AnalyticsEvent[];
  /** The newest failures, links and downloads both, whatever the period. */
  recentFailures: AnalyticsEvent[];
};

export type Options = {
  /** Whether a failure code is ours to fix (see failure-reasons.ts). */
  isOurs: (code: string | undefined) => boolean;
};

const emptyCounts = (): Counts => ({
  pageviews: 0,
  lookups: 0,
  lookupsOk: 0,
  started: 0,
  finished: 0,
  failed: 0,
  bytes: 0,
});

export function movedBytes(ev: AnalyticsEvent): number {
  let sum = 0;
  for (const n of Object.values(ev.moved ?? {})) if (Number.isFinite(n) && n > 0) sum += n;
  return sum;
}

function add(counts: Counts, ev: AnalyticsEvent): void {
  if (ev.type === "pageview") counts.pageviews++;
  else if (ev.type === "lookup") {
    counts.lookups++;
    if (ev.ok) counts.lookupsOk++;
  } else if (ev.type === "download") counts.started++;
  else if (ev.type === "result") {
    if (ev.ok) counts.finished++;
    else counts.failed++;
    counts.bytes += movedBytes(ev);
  }
}

/** The bar an event belongs to. Bars are in order and touch each other. */
function bucketIndex(buckets: { start: number; end: number }[], t: number): number {
  let lo = 0;
  let hi = buckets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (t < buckets[mid]!.start) hi = mid - 1;
    else if (t >= buckets[mid]!.end) lo = mid + 1;
    else return mid;
  }
  return -1;
}

function bump(map: Map<string, number>, key: string, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

const top = (map: Map<string, number>, n: number) =>
  [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);

export function summarise(events: AnalyticsEvent[], period: Period, options: Options): AdminStats {
  const { since, previous } = period;
  const now = emptyCounts();
  const before = emptyCounts();
  const buckets: BucketRow[] = period.buckets.map((b) => ({
    ...b,
    pageviews: 0,
    lookups: 0,
    lookupsOk: 0,
    started: 0,
    finished: 0,
    failed: 0,
    bytes: {},
  }));

  let dataFrom: number | null = null;
  let resultsFrom: number | null = null;
  for (const ev of events) {
    if (dataFrom === null || ev.t < dataFrom) dataFrom = ev.t;
    if (ev.type === "result" && (resultsFrom === null || ev.t < resultsFrom)) resultsFrom = ev.t;
  }

  let startedSinceResults = 0;
  let audio = 0;
  let video = 0;
  let retried = 0;
  const times: number[] = [];
  const review = { shown: 0, opened: 0, closed: 0 };
  const platforms = new Map<string, PlatformRow>();
  const pages = new Map<string, { count: number; before: number }>();
  const sources = new Map<string, { count: number; before: number; hosts: Map<string, number> }>();
  const reasons = {
    lookup: new Map<string, { count: number; before: number; sites: Map<string, number>; last: number }>(),
    result: new Map<string, { count: number; before: number; sites: Map<string, number>; last: number }>(),
  };
  const sites = new Map<string, { count: number; ours: number; codes: Map<string, number>; last: number }>();
  const wanted = new Map<string, { count: number; last: number }>();
  const routes = new Map<string, RouteRow>();

  const platform = (raw: string): PlatformRow => {
    const name = platformOf(raw);
    let row = platforms.get(name);
    if (!row) {
      row = { name, lookups: 0, lookupsOk: 0, ours: 0, started: 0, finished: 0, failed: 0, bytes: 0 };
      platforms.set(name, row);
    }
    return row;
  };

  for (const ev of events) {
    const current = ev.t >= since;
    const earlier = !current && ev.t >= previous.start && ev.t < previous.end;
    if (!current && !earlier) continue;
    add(current ? now : before, ev);

    if (ev.type === "pageview") {
      const page = ev.path || "/";
      const row = pages.get(page) ?? { count: 0, before: 0 };
      if (current) row.count++;
      else row.before++;
      pages.set(page, row);
      const kind = ev.ref ? sourceOf(ev.ref) : "Direct or unknown";
      const src = sources.get(kind) ?? { count: 0, before: 0, hosts: new Map() };
      if (current) {
        src.count++;
        if (ev.ref) bump(src.hosts, ev.ref.toLowerCase().replace(/^www\./, ""));
      } else src.before++;
      sources.set(kind, src);
    }

    const failed = (ev.type === "lookup" || ev.type === "result") && !ev.ok;
    if (failed) {
      const map = reasons[ev.type as "lookup" | "result"];
      const code = ev.code || "UNKNOWN";
      const row = map.get(code) ?? { count: 0, before: 0, sites: new Map(), last: 0 };
      if (current) {
        row.count++;
        row.last = Math.max(row.last, ev.t);
        const where = ev.host ?? ev.site;
        if (where) bump(row.sites, platformOf(where));
      } else row.before++;
      map.set(code, row);
    }

    if (!current) continue;

    // An event stamped a moment after "now" (a clock step) still counts today.
    const bucket = buckets[bucketIndex(buckets, ev.t)] ?? buckets[buckets.length - 1];
    if (bucket) {
      if (ev.type === "pageview") bucket.pageviews++;
      else if (ev.type === "lookup") {
        bucket.lookups++;
        if (ev.ok) bucket.lookupsOk++;
      } else if (ev.type === "download") bucket.started++;
      else if (ev.type === "result") {
        if (ev.ok) bucket.finished++;
        else bucket.failed++;
        for (const [route, n] of Object.entries(ev.moved ?? {})) {
          if (Number.isFinite(n) && n > 0) bucket.bytes[route] = (bucket.bytes[route] ?? 0) + n;
        }
      }
    }

    if (ev.type === "lookup") {
      const where = ev.site ?? ev.host;
      if (where) {
        const row = platform(where);
        row.lookups++;
        if (ev.ok) row.lookupsOk++;
        else if (options.isOurs(ev.code)) row.ours++;
      }
      if (!ev.ok && ev.host) {
        const name = platformOf(ev.host);
        const row = sites.get(name) ?? { count: 0, ours: 0, codes: new Map(), last: 0 };
        row.count++;
        if (options.isOurs(ev.code)) row.ours++;
        bump(row.codes, ev.code || "UNKNOWN");
        row.last = Math.max(row.last, ev.t);
        sites.set(name, row);
        if (ev.code === "UNSUPPORTED_SITE" || ev.code === "SITE_NOT_SUPPORTED") {
          const host = ev.host.toLowerCase().replace(/^www\./, "");
          const w = wanted.get(host) ?? { count: 0, last: 0 };
          w.count++;
          w.last = Math.max(w.last, ev.t);
          wanted.set(host, w);
        }
      }
    } else if (ev.type === "download") {
      if (ev.mode === "audio") audio++;
      else video++;
      if (resultsFrom !== null && ev.t >= resultsFrom) startedSinceResults++;
      if (ev.site) platform(ev.site).started++;
    } else if (ev.type === "result") {
      const where = ev.site ?? ev.host;
      if (where) {
        const row = platform(where);
        if (ev.ok) row.finished++;
        else row.failed++;
        row.bytes += movedBytes(ev);
      }
      if ((ev.tries ?? 1) > 1) retried++;
      if (ev.ok && Number.isFinite(ev.ms)) times.push(ev.ms!);
      const blank = (route: string): RouteRow => ({ route, downloads: 0, finished: 0, bytes: 0, ms: 0 });
      for (const [route, n] of Object.entries(ev.moved ?? {})) {
        const row = routes.get(route) ?? blank(route);
        if (Number.isFinite(n) && n > 0) row.bytes += n;
        routes.set(route, row);
      }
      if (ev.route) {
        const row = routes.get(ev.route) ?? blank(ev.route);
        row.downloads++;
        if (ev.ok) {
          row.finished++;
          row.ms += ev.ms ?? 0;
        }
        routes.set(ev.route, row);
      }
    } else if (ev.type === "review") {
      if (ev.action === "shown" || ev.action === "opened" || ev.action === "closed") review[ev.action]++;
    }
  }

  const reasonRows = (map: (typeof reasons)["lookup"]): ReasonRow[] =>
    [...map.entries()]
      .filter(([, r]) => r.count > 0)
      .map(([code, r]) => ({
        code,
        count: r.count,
        before: r.before,
        sites: top(r.sites, 4).map(([name, count]) => ({ name, count })),
        last: r.last,
      }))
      .sort((a, b) => b.count - a.count);

  times.sort((a, b) => a - b);
  const newest = (n: number, keep: (ev: AnalyticsEvent) => boolean) => {
    const out: AnalyticsEvent[] = [];
    for (let i = events.length - 1; i >= 0 && out.length < n; i--) if (keep(events[i]!)) out.push(events[i]!);
    return out;
  };

  return {
    period,
    dataFrom,
    resultsFrom,
    startedSinceResults,
    now,
    before,
    audio,
    video,
    buckets,
    platforms: [...platforms.values()].sort(
      (a, b) => b.lookups + b.started - (a.lookups + a.started) || a.name.localeCompare(b.name),
    ),
    pages: [...pages.entries()]
      .filter(([, p]) => p.count > 0)
      .map(([path, p]) => ({ path, ...p }))
      .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path)),
    sources: [...sources.entries()]
      .map(([kind, s]) => ({
        kind: kind as SourceKind | "Direct or unknown",
        count: s.count,
        before: s.before,
        top: top(s.hosts, 4).map(([host, count]) => ({ host, count })),
      }))
      .sort((a, b) => b.count - a.count),
    lookupReasons: reasonRows(reasons.lookup),
    downloadReasons: reasonRows(reasons.result),
    failingSites: [...sites.entries()]
      .map(([name, s]) => ({
        name,
        count: s.count,
        ours: s.ours,
        topCode: top(s.codes, 1)[0]?.[0] ?? "UNKNOWN",
        last: s.last,
      }))
      .sort((a, b) => b.ours - a.ours || b.count - a.count),
    wanted: [...wanted.entries()].map(([host, w]) => ({ host, ...w })).sort((a, b) => b.count - a.count || b.last - a.last),
    routes: [...routes.values()].sort((a, b) => b.downloads - a.downloads || b.bytes - a.bytes),
    retried,
    medianMs: times.length ? times[Math.floor((times.length - 1) / 2)]! : null,
    review,
    recent: newest(30, () => true),
    recentFailures: newest(40, (ev) => (ev.type === "lookup" || ev.type === "result") && !ev.ok),
  };
}

/** What went through a connection since a moment, for the optional daily cap. */
export function connectionBytesSince(events: AnalyticsEvent[], since: number): number {
  let sum = 0;
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i]!;
    // Events are close to in order, not strictly, so look an hour past it.
    if (ev.t < since - 3_600_000) break;
    if (ev.type !== "result" || ev.t < since) continue;
    // Tor is not counted: the cap is for the connection YTDLP_PROXY names.
    sum += (ev.moved?.warp ?? 0) + (ev.moved?.proxy ?? 0);
  }
  return sum;
}

/** The buckets as a spreadsheet file. Only numbers and dates, so nothing in it can act as a formula. */
export function daysCsv(stats: AdminStats, label: (ms: number) => string, now: number): string {
  const mb = (bytes: number | undefined) => ((bytes ?? 0) / 1024 / 1024).toFixed(1);
  const head = [
    "Date", "Visits", "Links checked", "Links that worked", "Downloads started", "Downloads finished",
    "Downloads failed", "MB direct", "MB through WARP", "MB through Tor", "MB through other proxy",
  ];
  const lines = stats.buckets
    .filter((b) => b.start <= now)
    .map((b) => [
      label(b.start), b.pageviews, b.lookups, b.lookupsOk, b.started, b.finished, b.failed,
      mb(b.bytes.direct), mb(b.bytes.warp), mb(b.bytes.tor), mb(b.bytes.proxy),
    ]);
  return [head, ...lines].map((l) => l.join(",")).join("\r\n") + "\r\n";
}
