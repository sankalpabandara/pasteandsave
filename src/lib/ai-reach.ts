// Where assistants and search engines meet the site: which of them send
// visitors, and which of them read pages. Built only from what this site
// records itself: the outside referrer of each page view, and a crawler log
// that holds the bot's name, the page path and nothing else (no address, no
// user agent text, no query string).
//
// Kept free of imports so the tests can load it directly.

export type BotKind = "ai-search" | "ai-user" | "ai-training" | "search" | "other";

export type BotRule = { name: string; kind: BotKind; pattern: RegExp };

/**
 * The crawlers worth counting. The kind says what the vendor documents the
 * bot is for: "ai-user" fetches a page because a person asked an assistant
 * about it, "ai-search" builds the index an assistant searches, "ai-training"
 * gathers text for model training. A user agent can be copied by anyone, so a
 * count here is what was claimed, not proof.
 */
export const BOTS: BotRule[] = [
  { name: "ChatGPT-User", kind: "ai-user", pattern: /ChatGPT-User/i },
  { name: "OAI-SearchBot", kind: "ai-search", pattern: /OAI-SearchBot/i },
  { name: "GPTBot", kind: "ai-training", pattern: /GPTBot/i },
  { name: "Perplexity-User", kind: "ai-user", pattern: /Perplexity-User/i },
  { name: "PerplexityBot", kind: "ai-search", pattern: /PerplexityBot/i },
  { name: "Claude-User", kind: "ai-user", pattern: /Claude-User/i },
  { name: "Claude-SearchBot", kind: "ai-search", pattern: /Claude-SearchBot/i },
  { name: "ClaudeBot", kind: "ai-training", pattern: /ClaudeBot/i },
  { name: "DuckAssistBot", kind: "ai-user", pattern: /DuckAssistBot/i },
  { name: "MistralAI-User", kind: "ai-user", pattern: /MistralAI-User/i },
  { name: "meta-externalagent", kind: "ai-training", pattern: /meta-externalagent/i },
  { name: "Amazonbot", kind: "ai-training", pattern: /Amazonbot/i },
  { name: "Bytespider", kind: "ai-training", pattern: /Bytespider/i },
  { name: "Applebot", kind: "search", pattern: /Applebot/i },
  { name: "Googlebot", kind: "search", pattern: /Googlebot/i },
  { name: "Bingbot", kind: "search", pattern: /bingbot/i },
  { name: "DuckDuckBot", kind: "search", pattern: /DuckDuckBot/i },
];

export function classifyBot(userAgent: string | null | undefined): { name: string; kind: BotKind } | null {
  if (!userAgent) return null;
  for (const b of BOTS) if (b.pattern.test(userAgent)) return { name: b.name, kind: b.kind };
  return null;
}

export type ReferrerRule = { name: string; kind: "assistant" | "search"; pattern: RegExp };

/** Referrer hostnames, as a page view records them. */
export const REFERRERS: ReferrerRule[] = [
  { name: "ChatGPT", kind: "assistant", pattern: /(^|\.)(chatgpt\.com|chat\.openai\.com|openai\.com)$/i },
  { name: "Perplexity", kind: "assistant", pattern: /(^|\.)perplexity\.ai$/i },
  { name: "Copilot", kind: "assistant", pattern: /(^|\.)copilot\.microsoft\.com$/i },
  { name: "Gemini", kind: "assistant", pattern: /(^|\.)gemini\.google\.com$/i },
  { name: "Claude", kind: "assistant", pattern: /(^|\.)claude\.ai$/i },
  { name: "Grok", kind: "assistant", pattern: /(^|\.)grok\.com$/i },
  { name: "DeepSeek", kind: "assistant", pattern: /(^|\.)chat\.deepseek\.com$/i },
  { name: "You.com", kind: "assistant", pattern: /(^|\.)you\.com$/i },
  { name: "Meta AI", kind: "assistant", pattern: /(^|\.)meta\.ai$/i },
  { name: "Google", kind: "search", pattern: /(^|\.)google\.(com?(\.[a-z]{2})?|[a-z]{2})$|^com\.google\.android\.googlequicksearchbox$/i },
  { name: "Bing", kind: "search", pattern: /(^|\.)bing\.com$/i },
  { name: "DuckDuckGo", kind: "search", pattern: /(^|\.)duckduckgo\.com$/i },
  { name: "Brave", kind: "search", pattern: /(^|\.)search\.brave\.com$/i },
  { name: "Yandex", kind: "search", pattern: /(^|\.)yandex\.(com(\.tr)?|[a-z]{2})$/i },
];

export function classifyReferrer(host: string | null | undefined): { name: string; kind: "assistant" | "search" } | null {
  if (!host) return null;
  const h = host.toLowerCase().replace(/^www[.]/, "");
  for (const r of REFERRERS) if (r.pattern.test(h)) return { name: r.name, kind: r.kind };
  return null;
}

export type PageviewEvent = { t: number; type: string; path?: string; ref?: string };
export type CrawlEntry = { t: number; bot: string; kind: BotKind; path: string; md: boolean };

export type ReferralRow = {
  source: string;
  kind: "assistant" | "search";
  visits: number;
  topLanding: { path: string; count: number }[];
};

export type CrawlRow = {
  bot: string;
  kind: BotKind;
  requests: number;
  pages: number;
  markdownRequests: number;
  topPaths: { path: string; count: number }[];
};

export type ReachWindow = { days: number; referrals: ReferralRow[]; crawls: CrawlRow[] };

export type ReachReport = {
  generatedAt: number;
  /** When the crawler log began, so a short history can say so. */
  crawlsFrom: number | null;
  windows: ReachWindow[];
  /** Visits per month from each source, oldest first, for the whole page view history. */
  monthly: { month: string; bySource: Record<string, number> }[];
};

const DAY = 24 * 60 * 60 * 1000;

function top(counts: Map<string, number>, n: number): { path: string; count: number }[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([path, count]) => ({ path, count }));
}

function windowFor(days: number, now: number, views: PageviewEvent[], crawls: CrawlEntry[]): ReachWindow {
  const since = now - days * DAY;
  const refs = new Map<string, { kind: "assistant" | "search"; visits: number; landing: Map<string, number> }>();
  for (const v of views) {
    if (v.type !== "pageview" || !Number.isFinite(v.t) || v.t < since || v.t > now) continue;
    const c = classifyReferrer(v.ref);
    if (!c) continue;
    const row = refs.get(c.name) ?? { kind: c.kind, visits: 0, landing: new Map() };
    row.visits++;
    const p = v.path ?? "/";
    row.landing.set(p, (row.landing.get(p) ?? 0) + 1);
    refs.set(c.name, row);
  }
  const bots = new Map<string, { kind: BotKind; requests: number; paths: Map<string, number>; md: number }>();
  for (const c of crawls) {
    if (!Number.isFinite(c.t) || c.t < since || c.t > now) continue;
    const row = bots.get(c.bot) ?? { kind: c.kind, requests: 0, paths: new Map(), md: 0 };
    row.requests++;
    if (c.md) row.md++;
    row.paths.set(c.path, (row.paths.get(c.path) ?? 0) + 1);
    bots.set(c.bot, row);
  }
  return {
    days,
    referrals: [...refs.entries()]
      .map(([source, r]) => ({ source, kind: r.kind, visits: r.visits, topLanding: top(r.landing, 5) }))
      .sort((a, b) => b.visits - a.visits),
    crawls: [...bots.entries()]
      .map(([bot, r]) => ({
        bot,
        kind: r.kind,
        requests: r.requests,
        pages: r.paths.size,
        markdownRequests: r.md,
        topPaths: top(r.paths, 5),
      }))
      .sort((a, b) => b.requests - a.requests),
  };
}

export function buildReach(views: PageviewEvent[], crawls: CrawlEntry[], now: number): ReachReport {
  const monthly = new Map<string, Record<string, number>>();
  for (const v of views) {
    if (v.type !== "pageview" || !Number.isFinite(v.t)) continue;
    const c = classifyReferrer(v.ref);
    if (!c) continue;
    const month = new Date(v.t).toISOString().slice(0, 7);
    const row = monthly.get(month) ?? {};
    row[c.name] = (row[c.name] ?? 0) + 1;
    monthly.set(month, row);
  }
  let crawlsFrom: number | null = null;
  for (const c of crawls) if (Number.isFinite(c.t) && (crawlsFrom === null || c.t < crawlsFrom)) crawlsFrom = c.t;
  return {
    generatedAt: now,
    crawlsFrom,
    windows: [windowFor(7, now, views, crawls), windowFor(28, now, views, crawls)],
    monthly: [...monthly.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, bySource]) => ({ month, bySource })),
  };
}

/**
 * How a month compares with the best month, for one source: used to say
 * plainly when a source that once sent a lot has dried up. Null when there is
 * nothing to compare.
 */
export function fallFromPeak(
  monthly: ReachReport["monthly"],
  source: string,
  now: number,
): { peakMonth: string; peak: number; latest: number; latestMonth: string; drop: number; latestIsProjected: boolean } | null {
  const series = monthly.map((m) => ({ month: m.month, n: m.bySource[source] ?? 0 }));
  if (series.length < 2) return null;
  const peak = series.reduce((a, b) => (b.n > a.n ? b : a));
  const last = series[series.length - 1];
  if (peak.n === 0 || peak.month === last.month) return null;
  // The month in progress holds only some of its days, so it is scaled up to a
  // whole month before it is compared with a whole one.
  const d = new Date(now);
  const inProgress = last.month === d.toISOString().slice(0, 7);
  const daysInMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const elapsed = d.getUTCDate() - 1 + (d.getUTCHours() + d.getUTCMinutes() / 60) / 24;
  const latest = inProgress && elapsed >= 1 ? Math.round((last.n * daysInMonth) / elapsed) : last.n;
  return { peakMonth: peak.month, peak: peak.n, latest, latestMonth: last.month, drop: 1 - latest / peak.n, latestIsProjected: inProgress && elapsed >= 1 };
}
