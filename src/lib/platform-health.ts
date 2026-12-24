// Which sites are working right now, worked out from what visitors actually
// did on this site. Nothing here is a made up test link: every number is a
// real link check that someone pasted, and whether it gave them a download
// list or not.
//
// Kept free of imports so the tests can load it directly.

export type HealthEvent = {
  t: number;
  type: string;
  ok?: boolean;
  site?: string;
  host?: string;
  code?: string;
};

export type Platform = {
  slug: string;
  name: string;
  /** Hostnames, matched exactly or as a parent domain. */
  hosts: string[];
  /** The start of the downloader's own name for the site, lower case. */
  extractors: string[];
};

/**
 * The mainstream sites that get a public row. Deliberately a short fixed list:
 * the event log also holds links to every other kind of site, and a row is
 * only ever made for these.
 */
export const PLATFORMS: Platform[] = [
  { slug: "youtube", name: "YouTube", hosts: ["youtube.com", "youtu.be", "youtube-nocookie.com"], extractors: ["youtube"] },
  { slug: "tiktok", name: "TikTok", hosts: ["tiktok.com"], extractors: ["tiktok"] },
  { slug: "instagram", name: "Instagram", hosts: ["instagram.com", "instagr.am"], extractors: ["instagram"] },
  { slug: "facebook", name: "Facebook", hosts: ["facebook.com", "fb.watch", "fb.com"], extractors: ["facebook"] },
  { slug: "x", name: "X (Twitter)", hosts: ["x.com", "twitter.com"], extractors: ["twitter"] },
  { slug: "pinterest", name: "Pinterest", hosts: ["pinterest.com", "pin.it"], extractors: ["pinterest"] },
  { slug: "vimeo", name: "Vimeo", hosts: ["vimeo.com"], extractors: ["vimeo"] },
  { slug: "dailymotion", name: "Dailymotion", hosts: ["dailymotion.com", "dai.ly"], extractors: ["dailymotion"] },
  { slug: "soundcloud", name: "SoundCloud", hosts: ["soundcloud.com"], extractors: ["soundcloud"] },
  { slug: "reddit", name: "Reddit", hosts: ["reddit.com", "redd.it"], extractors: ["reddit"] },
  { slug: "twitch", name: "Twitch", hosts: ["twitch.tv"], extractors: ["twitch"] },
  { slug: "linkedin", name: "LinkedIn", hosts: ["linkedin.com"], extractors: ["linkedin"] },
];

/**
 * Failures that say the service, or the site's hold on us, is the problem.
 * Only these count against a site. Anything else is a fault in the link, like
 * a private post, so a visitor pasting bad links cannot make a healthy site
 * look broken. A code nobody has seen before counts against the site, so a
 * new kind of breakage shows up here first rather than being hidden.
 */
export const SERVICE_CODES = new Set([
  "UPSTREAM_BLOCKED",
  "UNKNOWN",
  "RELAY_DOWN",
  "EXTRACTOR_TIMEOUT",
  "BUSY",
  "NO_FORMATS",
  "SITE_UNAVAILABLE_HERE",
]);

/**
 * Failures caused by the link or the post, not by the service. Every code
 * failure-reasons.ts puts on the link's side is here, and a test keeps it so:
 * a new link failure left out would count against a healthy site.
 */
export const LINK_CODES = new Set([
  "LIVE_NOW",
  "NOT_STARTED",
  "MEMBERS_ONLY",
  "LINK_CUT_SHORT",
  "PLAYLIST_NOT_SUPPORTED",
  "UNSUPPORTED_SITE",
  "SITE_NOT_SUPPORTED",
  "SHARE_LINK_DEAD",
  "NOT_MEDIA",
  "MEDIA_REMOVED",
  "PRIVATE",
  "LOGIN_REQUIRED",
  "LOGIN_ONLY",
  "AGE_RESTRICTED",
  "AGE_CHECK_REGION",
  "AGE_CHECK_COUNTRY",
  "GEO_BLOCKED",
  "DRM_PROTECTED",
  "EMBED_ONLY",
  "MEDIA_UNAVAILABLE",
  "PRIVATE_OR_LOGIN_REQUIRED",
  "NO_AUDIO",
]);

export type FailureKind = "service" | "link";

export function failureKind(code: string | undefined): FailureKind {
  const c = (code || "UNKNOWN").toUpperCase();
  if (LINK_CODES.has(c)) return "link";
  return "service";
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function platformOfHost(host: string | undefined): Platform | null {
  if (!host) return null;
  const h = host.toLowerCase().replace(/^www[.]/, "");
  return PLATFORMS.find((p) => p.hosts.some((d) => hostMatches(h, d))) ?? null;
}

export function platformOfExtractor(name: string | undefined): Platform | null {
  if (!name) return null;
  const n = name.toLowerCase();
  return PLATFORMS.find((p) => p.extractors.some((x) => n.startsWith(x))) ?? null;
}

export type HealthState = "working" | "some-failures" | "mostly-failing" | "no-data";

/** Checks needed in a window before it may say anything about a site. */
export const MIN_CHECKS = 20;
/** The share that passed at or above which a site counts as working. */
export const WORKING_AT = 0.85;
/** Below this share, most checks are failing. */
export const FAILING_BELOW = 0.6;

export function stateFor(passed: number, counted: number, minimum: number = MIN_CHECKS): HealthState {
  if (counted < minimum) return "no-data";
  const rate = passed / counted;
  if (rate >= WORKING_AT) return "working";
  if (rate < FAILING_BELOW) return "mostly-failing";
  return "some-failures";
}

/** Checks a single day needs before a bad day may override a good week. */
export const MIN_DAY_CHECKS = 10;

const SEVERITY: Record<HealthState, number> = {
  working: 0,
  "no-data": 0,
  "some-failures": 1,
  "mostly-failing": 2,
};

/**
 * The week sets the state, so a handful of failures cannot flip a site. A day
 * with enough checks may make it worse, so a site that breaks today is not
 * shown as working until the week catches up.
 */
export function combinedState(week: HealthState, dayPassed: number, dayCounted: number): HealthState {
  if (dayCounted < MIN_DAY_CHECKS) return week;
  // A day is judged with its own, smaller minimum: it is a warning, not a verdict.
  const day = stateFor(dayPassed, dayCounted, MIN_DAY_CHECKS);
  return SEVERITY[day] > SEVERITY[week] ? day : week;
}

export type WindowStats = {
  /** Link checks that gave a download list. */
  ok: number;
  /** Failures that count against the site. */
  serviceFailures: number;
  /** Failures caused by the link, listed apart and never counted against the site. */
  linkFailures: number;
  /** ok plus serviceFailures: the checks the rate is made from. */
  counted: number;
  /** ok divided by counted, or null when nothing was counted. */
  rate: number | null;
};

export type PlatformHealth = {
  slug: string;
  name: string;
  state: HealthState;
  day: WindowStats;
  week: WindowStats;
  /** The most common service failure code in the week, if any. */
  topServiceCode: string | null;
  /** When the latest link check that worked happened, in ms, or null. */
  lastOkAt: number | null;
};

export type HealthReport = {
  generatedAt: number;
  /** The oldest event the numbers could draw on, so a short history can say so. */
  dataFrom: number | null;
  platforms: PlatformHealth[];
};

const DAY = 24 * 60 * 60 * 1000;

function emptyWindow(): WindowStats {
  return { ok: 0, serviceFailures: 0, linkFailures: 0, counted: 0, rate: null };
}

function finish(w: WindowStats): WindowStats {
  w.counted = w.ok + w.serviceFailures;
  w.rate = w.counted > 0 ? w.ok / w.counted : null;
  return w;
}

/** Builds a row for every platform in the list, even those with no checks at all. */
export function buildHealth(events: HealthEvent[], now: number): HealthReport {
  const rows = new Map(
    PLATFORMS.map((p) => [
      p.slug,
      {
        platform: p,
        day: emptyWindow(),
        week: emptyWindow(),
        codes: new Map<string, number>(),
        lastOkAt: null as number | null,
      },
    ]),
  );
  let dataFrom: number | null = null;

  for (const ev of events) {
    if (ev.type !== "lookup" || !Number.isFinite(ev.t)) continue;
    if (dataFrom === null || ev.t < dataFrom) dataFrom = ev.t;
    const age = now - ev.t;
    if (age < 0 || age > 7 * DAY) continue;
    const platform = ev.ok ? platformOfExtractor(ev.site) : platformOfHost(ev.host);
    if (!platform) continue;
    const row = rows.get(platform.slug);
    if (!row) continue;
    const inDay = age <= DAY;
    if (ev.ok) {
      row.week.ok++;
      if (inDay) row.day.ok++;
      if (row.lastOkAt === null || ev.t > row.lastOkAt) row.lastOkAt = ev.t;
    } else if (failureKind(ev.code) === "service") {
      row.week.serviceFailures++;
      if (inDay) row.day.serviceFailures++;
      const c = (ev.code || "UNKNOWN").toUpperCase();
      row.codes.set(c, (row.codes.get(c) ?? 0) + 1);
    } else {
      row.week.linkFailures++;
      if (inDay) row.day.linkFailures++;
    }
  }

  const platforms = [...rows.values()].map((r) => {
    const week = finish(r.week);
    const day = finish(r.day);
    // The state is read from the week: a day of one site holds too few checks
    // for most of them to say anything at all.
    const state = combinedState(stateFor(week.ok, week.counted), day.ok, day.counted);
    const topServiceCode = [...r.codes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return {
      slug: r.platform.slug,
      name: r.platform.name,
      state,
      day,
      week,
      topServiceCode,
      lastOkAt: r.lastOkAt,
    };
  });
  return { generatedAt: now, dataFrom, platforms };
}

export type StatusChange = {
  t: number;
  slug: string;
  name: string;
  from: HealthState;
  to: HealthState;
};

/** The state changes between two reports, for the change log. */
export function diffStates(previous: Record<string, HealthState>, report: HealthReport): StatusChange[] {
  const out: StatusChange[] = [];
  for (const p of report.platforms) {
    const before = previous[p.slug];
    if (before && before !== p.state) {
      out.push({ t: report.generatedAt, slug: p.slug, name: p.name, from: before, to: p.state });
    }
  }
  return out;
}

export const STATE_LABEL: Record<HealthState, string> = {
  working: "Working",
  "some-failures": "Some links failing",
  "mostly-failing": "Mostly failing",
  "no-data": "Not enough recent checks",
};

/** Plain words for the codes a visitor or an assistant may meet. */
export const CODE_MEANING: Record<string, string> = {
  UPSTREAM_BLOCKED: "the site refused our server",
  UNKNOWN: "an error we could not name",
  RELAY_DOWN: "our relay for that site was down",
  EXTRACTOR_TIMEOUT: "the site took too long to answer",
  BUSY: "we were busy with other links",
  NO_FORMATS: "the site gave no download list",
  SITE_UNAVAILABLE_HERE: "the site is not reachable from our server",
};
