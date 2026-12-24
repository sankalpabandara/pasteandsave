// The question inbox: what people seem to be asking, found in what the site
// already measures, with a draft answer built only from numbers the site
// measured and facts that carry a source. Nothing here publishes anything.
// Every draft starts as "draft" and waits for the owner to approve it.
//
// Kept free of runtime imports so the tests can load it directly. Facts, the
// reports and the health helpers are passed in, and only types are imported.

import type { ReachReport } from "./ai-reach";
import type * as Health from "./platform-health";

/** The parts of platform-health this module uses, handed in by the caller. */
export type InboxHelpers = Pick<typeof Health, "PLATFORMS" | "STATE_LABEL" | "CODE_MEANING" | "failureKind" | "platformOfHost">;

export type InboxFact = { id: string; statement: string; source: string };

export type LookupEvent = { t: number; type: string; ok?: boolean; host?: string; code?: string };

export type SearchQuery = { query: string; impressions: number; clicks: number; position: number };

export type CandidateKind = "platform-state" | "link-failure" | "assistant-landing" | "search-query";

export type Candidate = {
  /** Stable from one day to the next, so a decision on it is remembered. */
  id: string;
  kind: CandidateKind;
  question: string;
  /** What was measured that made this a candidate, in one plain sentence. */
  evidence: string;
  /** Higher is more worth answering. */
  score: number;
  factIds: string[];
  /** A draft answer, or null when it would need research no fact or number here can give. */
  answer: string | null;
  /** What a person must still do before this could be published. */
  needs: string;
};

export type InboxInputs = {
  now: number;
  health: Health.HealthReport;
  helpers: InboxHelpers;
  events: LookupEvent[];
  reach: ReachReport;
  queries: SearchQuery[];
  facts: InboxFact[];
};

// ---------------------------------------------------------------------------
// Writing rules, the same ones every page on the site follows

const BANNED = /\b(seamless|robust|leverage|elevate|unlock|empower|streamline|cutting.edge|revolutionis|delve|tapestry|game.changer)/i;

/** The reasons a text breaks the site's writing rules, or an empty list. */
export function writingProblems(text: string): string[] {
  const out: string[] = [];
  if (/[–—]/.test(text)) out.push("contains an em or en dash");
  if (/ - /.test(text)) out.push("uses a hyphen as a dash");
  if (BANNED.test(text)) out.push("uses a stock word");
  return out;
}

// ---------------------------------------------------------------------------
// Plain explanations of why a link fails, one per code

/** What each code means for the person who pasted the link. Matches what the site tells them at the time. */
export const LINK_EXPLAIN: Record<string, string> = {
  UNSUPPORTED_SITE: "the address is not a video page the downloader can read, for example a page that is not a single video",
  SITE_NOT_SUPPORTED: "the address is not a video page the downloader can read",
  SHARE_LINK_DEAD: "the share link no longer leads to a video, which usually means the post was deleted",
  NOT_MEDIA: "the address leads to a page with no video or audio in it",
  MEDIA_REMOVED: "the video or post was deleted or taken down",
  PRIVATE: "the post is private",
  LOGIN_REQUIRED: "the site asks for a login before it shows the post",
  LOGIN_ONLY: "the site only shows the post to people who are logged in",
  AGE_RESTRICTED: "the video is age restricted",
  AGE_CHECK_REGION: "the site asks visitors from the server's country to prove their age first",
  GEO_BLOCKED: "the video is not available in the country the server is in",
  DRM_PROTECTED: "the video is copy protected",
  EMBED_ONLY: "the video can only be played inside the page that embeds it",
  LINK_CUT_SHORT: "the link was cut short when it was copied",
  NOT_STARTED: "the video has not been shown yet",
  MEMBERS_ONLY: "only paying members can watch the video",
  LIVE_NOW: "the live stream is still on air",
};

const DAY = 24 * 60 * 60 * 1000;

function fnv(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

const pct = (r: number | null) => (r === null ? "no checks" : `${Math.floor(r * 100)}%`);

// ---------------------------------------------------------------------------
// Candidates

function platformStateCandidates(inp: InboxInputs): Candidate[] {
  const out: Candidate[] = [];
  for (const p of inp.health.platforms) {
    if (p.state === "working" || p.state === "no-data") continue;
    const { CODE_MEANING, STATE_LABEL } = inp.helpers;
    const known = p.topServiceCode ? CODE_MEANING[p.topServiceCode] : undefined;
    const problem = known ? `that ${known}` : "an error we could not name yet";
    const answer =
      `Downloads from ${p.name} are showing as "${STATE_LABEL[p.state].toLowerCase()}" on the status page. ` +
      `${pct(p.week.rate)} of ${p.week.counted} link checks in the last 7 days gave a download list. ` +
      `The most common problem was ${problem}. ` +
      `Links that failed because the post was private or removed are not counted against ${p.name}. ` +
      `The live numbers are on https://pasteandsave.com/status.`;
    out.push({
      id: `state:${p.slug}`,
      kind: "platform-state",
      question: `Is ${p.name} downloading working right now?`,
      evidence: `${p.name} is "${STATE_LABEL[p.state].toLowerCase()}": ${pct(p.week.rate)} of ${p.week.counted} checks in 7 days, ${pct(p.day.rate)} of ${p.day.counted} in 24 hours.`,
      score: 50 + Math.min(40, p.week.counted / 5) + (p.state === "mostly-failing" ? 30 : 0),
      factIds: ["status-method"],
      answer,
      needs: "Nothing to publish. This answer is rebuilt each day from the status data. Look into the cause if the site stays below working for more than a day.",
    });
  }
  return out;
}

function linkFailureCandidates(inp: InboxInputs): Candidate[] {
  const since = inp.now - 28 * DAY;
  // Per site, how many checks failed for each cause the site can explain.
  const bySite = new Map<string, Map<string, number>>();
  for (const e of inp.events) {
    if (e.type !== "lookup" || e.ok || !Number.isFinite(e.t) || e.t < since || e.t > inp.now) continue;
    const platform = inp.helpers.platformOfHost(e.host);
    const code = (e.code || "UNKNOWN").toUpperCase();
    if (!platform || inp.helpers.failureKind(code) !== "link" || !LINK_EXPLAIN[code]) continue;
    const causes = bySite.get(platform.slug) ?? new Map<string, number>();
    causes.set(code, (causes.get(code) ?? 0) + 1);
    bySite.set(platform.slug, causes);
  }
  const out: Candidate[] = [];
  for (const [slug, causes] of bySite) {
    const platform = inp.helpers.PLATFORMS.find((p) => p.slug === slug);
    // A cause seen only a few times is noise, not a pattern.
    const top = [...causes.entries()].filter(([, n]) => n >= 8).sort((x, y) => y[1] - x[1]).slice(0, 3);
    if (!platform || top.length === 0) continue;
    const total = top.reduce((t, [, n]) => t + n, 0);
    const list = top.map(([code, n]) => `${LINK_EXPLAIN[code]} (${n} checks)`);
    out.push({
      id: `link:${slug}`,
      kind: "link-failure",
      question: `Why does ${platform.name} not work for some links?`,
      evidence: `In 28 days, ${total} ${platform.name} link checks failed for reasons in the link itself, not a fault of our service. Most common: ${list.join("; ")}.`,
      score: 20 + Math.min(40, total),
      factIds: ["permission", "formats"],
      answer:
        `A ${platform.name} link can fail for a few reasons. The most common in the last 28 days were: ${top
          .map(([code]) => LINK_EXPLAIN[code])
          .join("; ")}. ` +
        `PasteAndSave can only save public posts, the same ones a person can open without logging in. ` +
        `If the link opens for you in a private browser window, paste it again. ` +
        `If it does not open there, it cannot be saved.`,
      needs: "Check that the reasons are true for the kind of link people actually paste. The event log keeps the host and the code, not the full link, so the exact cause is not known.",
    });
  }
  return out;
}

function assistantLandingCandidates(inp: InboxInputs): Candidate[] {
  const w = inp.reach.windows.find((x) => x.days === 28);
  const out: Candidate[] = [];
  for (const r of w?.referrals ?? []) {
    if (r.kind !== "assistant") continue;
    for (const l of r.topLanding) {
      if (l.count < 10) continue;
      out.push({
        id: `landing:${r.source}:${l.path}`,
        kind: "assistant-landing",
        question: `What is ${r.source} sending people to ${l.path} to find out?`,
        evidence: `${l.count} visits from ${r.source} landed on ${l.path} in 28 days.`,
        score: 15 + Math.min(40, l.count),
        factIds: [],
        answer: null,
        needs: "Ask the assistant the questions that should lead to this page, read what it says, and check that the page answers them in its first screen and in its Markdown version.",
      });
    }
  }
  return out;
}

const QUESTION_START = /^(how|what|why|can|could|is|are|does|do|will|where|which|who|when|should)\b/i;

function stems(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 3 && !["that", "this", "with", "from", "what", "have", "your", "download", "downloader", "video", "does", "work"].includes(w))
      .map((w) => w.replace(/(ing|ed|es|s)$/, "")),
  );
}

function searchQueryCandidates(inp: InboxInputs): Candidate[] {
  const out: Candidate[] = [];
  for (const q of inp.queries) {
    if (!QUESTION_START.test(q.query.trim()) || q.impressions < 20) continue;
    const words = stems(q.query);
    const hits = inp.facts
      .map((f) => ({ f, overlap: [...stems(f.statement)].filter((w) => words.has(w)).length }))
      .filter((x) => x.overlap >= 2)
      .sort((a, b) => b.overlap - a.overlap)
      .slice(0, 2);
    out.push({
      id: `query:${fnv(q.query.toLowerCase().trim())}`,
      kind: "search-query",
      question: q.query.trim(),
      evidence: `${q.impressions} searches showed the site, ${q.clicks} clicks, average position ${q.position.toFixed(1)}.`,
      score: 10 + Math.min(50, q.impressions / 4) + (q.position > 8 ? 10 : 0),
      factIds: hits.map((h) => h.f.id),
      answer: hits.length ? hits.map((h) => `${h.f.statement} (${h.f.source})`).join("\n\n") : null,
      needs: hits.length
        ? "The answer is the matching checked facts, joined. Make sure they answer this exact question before using them."
        : "No checked fact matches this question. It needs real research and a new fact with a source before anyone writes an answer.",
    });
  }
  return out;
}

export type InboxReport = { generatedAt: number; candidates: Candidate[]; dropped: { id: string; reasons: string[] }[] };

/** The day's candidates, best first. A draft that breaks the writing rules is dropped, with the reason, never shown. */
export function buildInbox(inp: InboxInputs, limit = 30): InboxReport {
  const all = [
    ...platformStateCandidates(inp),
    ...linkFailureCandidates(inp),
    ...assistantLandingCandidates(inp),
    ...searchQueryCandidates(inp),
  ];
  const dropped: InboxReport["dropped"] = [];
  const kept: Candidate[] = [];
  for (const c of all) {
    const problems = writingProblems(`${c.question} ${c.answer ?? ""} ${c.evidence}`);
    if (problems.length) dropped.push({ id: c.id, reasons: problems });
    else kept.push(c);
  }
  kept.sort((a, b) => b.score - a.score);
  return { generatedAt: inp.now, candidates: kept.slice(0, limit), dropped };
}

// ---------------------------------------------------------------------------
// The queue: what has been decided

export type QueueStatus = "draft" | "approved" | "rejected";

export type QueueItem = Candidate & {
  status: QueueStatus;
  firstSeen: number;
  lastSeen: number;
  decidedAt?: number;
  /** The answer as it stood when it was approved. Later runs never change it. */
  approvedAnswer?: string | null;
};

const STALE_DRAFT_MS = 30 * DAY;

/**
 * Folds a day's candidates into the queue. A decision is never undone by a
 * later run: an approved item keeps the answer it was approved with, a
 * rejected item stays rejected, and only drafts follow the new numbers.
 */
export function mergeQueue(queue: QueueItem[], report: InboxReport): QueueItem[] {
  const byId = new Map(queue.map((q) => [q.id, q]));
  for (const c of report.candidates) {
    const old = byId.get(c.id);
    if (!old) {
      byId.set(c.id, { ...c, status: "draft", firstSeen: report.generatedAt, lastSeen: report.generatedAt });
    } else if (old.status === "draft") {
      byId.set(c.id, { ...old, ...c, status: "draft", lastSeen: report.generatedAt });
    } else {
      byId.set(c.id, { ...old, lastSeen: report.generatedAt, evidence: c.evidence });
    }
  }
  return [...byId.values()].filter((q) => q.status !== "draft" || report.generatedAt - q.lastSeen < STALE_DRAFT_MS);
}

/** Records the owner's decision on one item. Returns the new queue, or null when the item is not there. */
export function decide(queue: QueueItem[], id: string, status: QueueStatus, now: number): QueueItem[] | null {
  const item = queue.find((q) => q.id === id);
  if (!item) return null;
  return queue.map((q) =>
    q.id !== id
      ? q
      : {
          ...q,
          status,
          decidedAt: status === "draft" ? undefined : now,
          approvedAnswer: status === "approved" ? q.answer : undefined,
        },
  );
}
