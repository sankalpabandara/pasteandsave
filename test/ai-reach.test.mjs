// What assistants and search engines do on the site, and the question inbox
// built from it. Everything here is unit level: the modules are import free.
//
// Run:  node --test test/ai-reach.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { BOTS, buildReach, classifyBot, classifyReferrer, fallFromPeak } from "../src/lib/ai-reach.ts";
import { LINK_EXPLAIN, buildInbox, decide, mergeQueue, writingProblems } from "../src/lib/question-inbox.ts";
import { CODE_MEANING, PLATFORMS, STATE_LABEL, buildHealth, failureKind, LINK_CODES, platformOfHost, SERVICE_CODES } from "../src/lib/platform-health.ts";
import { FACTS } from "../src/content/facts.ts";

const read = (p) => fs.readFileSync(path.join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 11, 12, 0, 0); // 11 Dec 2026, 12:00 UTC

// ---------------------------------------------------------------------------
// Bots and referrers

test("bots are told apart by what the vendor says they are for", () => {
  const cases = [
    ["Mozilla/5.0 AppleWebKit/537.36; compatible; ChatGPT-User/1.0; +https://openai.com/bot", "ChatGPT-User", "ai-user"],
    ["Mozilla/5.0; compatible; OAI-SearchBot/1.0", "OAI-SearchBot", "ai-search"],
    ["Mozilla/5.0; compatible; GPTBot/1.2", "GPTBot", "ai-training"],
    ["Mozilla/5.0; compatible; PerplexityBot/1.0", "PerplexityBot", "ai-search"],
    ["Mozilla/5.0; compatible; Perplexity-User/1.0", "Perplexity-User", "ai-user"],
    ["Mozilla/5.0; compatible; Claude-User/1.0", "Claude-User", "ai-user"],
    ["Mozilla/5.0; compatible; ClaudeBot/1.0", "ClaudeBot", "ai-training"],
    ["Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "Googlebot", "search"],
    ["Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)", "Bingbot", "search"],
  ];
  for (const [ua, name, kind] of cases) assert.deepEqual(classifyBot(ua), { name, kind }, ua);
});

test("a person's browser and an empty header are not bots", () => {
  assert.equal(classifyBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1"), null);
  assert.equal(classifyBot("DuckDuckBot/1.0; (+http://duckduckgo.com/duckduckbot.html)")?.name, "DuckDuckBot");
  assert.equal(classifyBot(""), null);
  assert.equal(classifyBot(null), null);
  assert.equal(classifyBot(undefined), null);
});

test("the specific bot wins over its vendor's general one, and no two bots share a name", () => {
  assert.equal(classifyBot("ChatGPT-User GPTBot").name, "ChatGPT-User");
  const names = BOTS.map((b) => b.name);
  assert.equal(new Set(names).size, names.length);
});

test("referrers are read from the host, with or without www, and lookalikes are refused", () => {
  assert.deepEqual(classifyReferrer("chatgpt.com"), { name: "ChatGPT", kind: "assistant" });
  assert.deepEqual(classifyReferrer("www.chatgpt.com"), { name: "ChatGPT", kind: "assistant" });
  assert.deepEqual(classifyReferrer("chat.openai.com"), { name: "ChatGPT", kind: "assistant" });
  assert.deepEqual(classifyReferrer("perplexity.ai"), { name: "Perplexity", kind: "assistant" });
  assert.deepEqual(classifyReferrer("www.google.com"), { name: "Google", kind: "search" });
  assert.deepEqual(classifyReferrer("www.google.com.au"), { name: "Google", kind: "search" });
  assert.deepEqual(classifyReferrer("DuckDuckGo.com"), { name: "DuckDuckGo", kind: "search" });
  assert.deepEqual(classifyReferrer("www.google.co.uk"), { name: "Google", kind: "search" });
  assert.deepEqual(classifyReferrer("www.google.de"), { name: "Google", kind: "search" });
  assert.deepEqual(classifyReferrer("yandex.ru"), { name: "Yandex", kind: "search" });
  for (const bad of ["google.com.evil.example", "google.example.org", "yandex.evil.example", "notchatgpt.com", "chatgpt.com.evil.example", "evil-perplexity.ai", "google.evil.example", "t.co", "", null, undefined]) {
    assert.equal(classifyReferrer(bad), null, String(bad));
  }
});

// ---------------------------------------------------------------------------
// The report

function view(daysAgo, ref, p = "/") {
  return { t: NOW - daysAgo * DAY, type: "pageview", path: p, ref };
}

test("the report counts only assistant and search referrers, inside each window", () => {
  const views = [
    view(1, "chatgpt.com", "/"),
    view(2, "chatgpt.com", "/video-to-mp3-converter"),
    view(3, "chatgpt.com", "/"),
    view(10, "chatgpt.com", "/"),
    view(1, "www.google.com", "/tiktok-video-downloader"),
    view(1, "facebook.com", "/"),
    view(1, undefined, "/"),
    { t: NOW - DAY, type: "lookup", ref: "chatgpt.com" },
    { t: NOW + DAY, type: "pageview", path: "/", ref: "chatgpt.com" },
    { t: NaN, type: "pageview", path: "/", ref: "chatgpt.com" },
  ];
  const r = buildReach(views, [], NOW);
  const w7 = r.windows.find((w) => w.days === 7);
  const w28 = r.windows.find((w) => w.days === 28);
  assert.equal(w7.referrals.find((x) => x.source === "ChatGPT").visits, 3);
  assert.equal(w28.referrals.find((x) => x.source === "ChatGPT").visits, 4);
  assert.deepEqual(w7.referrals.find((x) => x.source === "ChatGPT").topLanding[0], { path: "/", count: 2 });
  assert.equal(w7.referrals.find((x) => x.source === "Google").visits, 1);
  assert.ok(!w7.referrals.some((x) => /facebook/i.test(x.source)));
  assert.equal(w7.referrals[0].source, "ChatGPT", "most visits first");
});

test("crawler reads are counted per bot, with pages and Markdown reads", () => {
  const crawls = [
    { t: NOW - DAY, bot: "OAI-SearchBot", kind: "ai-search", path: "/", md: false },
    { t: NOW - DAY, bot: "OAI-SearchBot", kind: "ai-search", path: "/", md: false },
    { t: NOW - 2 * DAY, bot: "OAI-SearchBot", kind: "ai-search", path: "/agent", md: true },
    { t: NOW - 3 * DAY, bot: "ChatGPT-User", kind: "ai-user", path: "/whatsapp-audio-sticker-maker", md: false },
    { t: NOW - 20 * DAY, bot: "ClaudeBot", kind: "ai-training", path: "/", md: false },
  ];
  const r = buildReach([], crawls, NOW);
  const w7 = r.windows.find((w) => w.days === 7);
  const oai = w7.crawls.find((c) => c.bot === "OAI-SearchBot");
  assert.equal(oai.requests, 3);
  assert.equal(oai.pages, 2);
  assert.equal(oai.markdownRequests, 1);
  assert.ok(!w7.crawls.some((c) => c.bot === "ClaudeBot"), "20 days ago is outside 7 days");
  assert.ok(r.windows.find((w) => w.days === 28).crawls.some((c) => c.bot === "ClaudeBot"));
  assert.equal(r.crawlsFrom, NOW - 20 * DAY, "says when the log begins");
  assert.equal(buildReach([], [], NOW).crawlsFrom, null);
});

test("monthly totals run oldest first, per source", () => {
  const views = [
    { t: Date.UTC(2026, 7, 5), type: "pageview", path: "/", ref: "chatgpt.com" },
    { t: Date.UTC(2026, 7, 6), type: "pageview", path: "/", ref: "chatgpt.com" },
    { t: Date.UTC(2026, 6, 5), type: "pageview", path: "/", ref: "chatgpt.com" },
    { t: Date.UTC(2026, 7, 7), type: "pageview", path: "/", ref: "bing.com" },
  ];
  const m = buildReach(views, [], NOW).monthly;
  assert.deepEqual(m.map((x) => x.month), ["2026-07", "2026-08"]);
  assert.equal(m[1].bySource.ChatGPT, 2);
  assert.equal(m[1].bySource.Bing, 1);
});

test("a fall from the best month is measured, and the month in progress is scaled up fairly", () => {
  const monthly = [
    { month: "2026-08", bySource: { ChatGPT: 744 } },
    { month: "2026-09", bySource: { ChatGPT: 566 } },
    { month: "2026-11", bySource: { ChatGPT: 51 } },
    { month: "2026-12", bySource: { ChatGPT: 43 } },
  ];
  const d = fallFromPeak(monthly, "ChatGPT", NOW);
  assert.equal(d.peakMonth, "2026-08");
  assert.equal(d.peak, 744);
  assert.equal(d.latestIsProjected, true);
  // 10.5 days of 31 elapsed: 43 so far is about 127 for the whole month.
  assert.ok(d.latest > 120 && d.latest < 135, `latest ${d.latest}`);
  assert.ok(d.drop > 0.8 && d.drop < 0.85);
  const early = fallFromPeak(monthly, "ChatGPT", Date.UTC(2026, 11, 1, 6));
  assert.equal(early.latestIsProjected, false, "under a day in, there is nothing to scale from");
  assert.equal(early.latest, 43);
});

test("no fall is reported when there is nothing to compare", () => {
  assert.equal(fallFromPeak([], "ChatGPT", NOW), null);
  assert.equal(fallFromPeak([{ month: "2026-12", bySource: { ChatGPT: 5 } }], "ChatGPT", NOW), null);
  assert.equal(fallFromPeak([{ month: "2026-11", bySource: { Bing: 5 } }, { month: "2026-12", bySource: { Bing: 9 } }], "ChatGPT", NOW), null);
  assert.equal(fallFromPeak([{ month: "2026-11", bySource: { ChatGPT: 5 } }, { month: "2026-12", bySource: { ChatGPT: 9 } }], "ChatGPT", NOW), null, "the latest month is the best");
});

// ---------------------------------------------------------------------------
// The question inbox

const facts = FACTS.map((f) => ({ id: f.id, statement: f.statement, source: f.source }));

function lookups(host, n, ok, code) {
  // A success records the extractor's own name, a failure records the host.
  const site = host.replace(/^www\./, "").split(".")[0];
  return Array.from({ length: n }, (_, i) => ({ t: NOW - (i % 5) * DAY - 1000, type: "lookup", ok, ...(ok ? { site } : { host, code }) }));
}

function inputs(over = {}) {
  const events = over.events ?? [];
  return {
    now: NOW,
    health: buildHealth(events, NOW),
    helpers: { PLATFORMS, STATE_LABEL, CODE_MEANING, failureKind, platformOfHost },
    events,
    reach: buildReach(over.views ?? [], [], NOW),
    queries: over.queries ?? [],
    facts,
  };
}

test("a site that is failing becomes a candidate, a working one does not", () => {
  const events = [...lookups("www.tiktok.com", 15, true), ...lookups("www.tiktok.com", 15, false, "UPSTREAM_BLOCKED"), ...lookups("www.youtube.com", 40, true)];
  const inbox = buildInbox(inputs({ events }));
  const tt = inbox.candidates.find((c) => c.id === "state:tiktok");
  assert.ok(tt, "TikTok is at 50%");
  assert.match(tt.question, /TikTok/);
  assert.match(tt.answer, /status/);
  assert.ok(tt.answer.includes("https://pasteandsave.com/status"));
  assert.match(tt.answer, /The most common problem was (that |an error we could not name yet)/);
  assert.ok(!/was that an error/.test(tt.answer));
  assert.ok(!inbox.candidates.some((c) => c.id === "state:youtube"));
});

test("a site with too few checks is never called failing", () => {
  const events = lookups("www.tiktok.com", 6, false, "UPSTREAM_BLOCKED");
  assert.ok(!buildInbox(inputs({ events })).candidates.some((c) => c.id.startsWith("state:")));
});

test("repeated link failures become a plain explanation, only for known causes", () => {
  const events = [...lookups("www.instagram.com", 12, false, "PRIVATE"), ...lookups("www.instagram.com", 12, false, "SOMETHING_NEW"), ...lookups("www.instagram.com", 3, false, "MEDIA_REMOVED")];
  const inbox = buildInbox(inputs({ events }));
  const ig = inbox.candidates.filter((c) => c.id === "link:instagram");
  assert.equal(ig.length, 1, "one candidate per site, not one per cause");
  assert.match(ig[0].answer, /the post is private/);
  assert.match(ig[0].answer, /public posts/);
  assert.match(ig[0].evidence, /12 checks/);
  assert.ok(!/SOMETHING_NEW|deleted/.test(ig[0].answer + ig[0].evidence), "an unknown code gets no invented reason, and 3 checks is too few to be a pattern");
});

test("every code with an explanation is a real link code, and none is a service code", () => {
  for (const code of Object.keys(LINK_EXPLAIN)) {
    assert.ok(LINK_CODES.has(code), code);
    assert.ok(!SERVICE_CODES.has(code), code);
  }
});

test("an assistant that keeps sending people to one page is a candidate with no invented answer", () => {
  const views = Array.from({ length: 14 }, (_, i) => view(i % 6, "chatgpt.com", "/video-to-mp3-converter"));
  const c = buildInbox(inputs({ views })).candidates.find((x) => x.kind === "assistant-landing");
  assert.ok(c);
  assert.equal(c.answer, null);
  assert.match(c.needs, /Ask the assistant/);
});

test("search questions are answered from matching facts or not at all", () => {
  const queries = [
    { query: "is pasteandsave free", impressions: 400, clicks: 12, position: 9.4 },
    { query: "how long does a download link last", impressions: 90, clicks: 1, position: 14 },
    { query: "tiktok downloader", impressions: 5000, clicks: 100, position: 3 },
    { query: "what is the airspeed of a swallow", impressions: 60, clicks: 0, position: 30 },
    { query: "is pasteandsave rare", impressions: 3, clicks: 0, position: 30 },
  ];
  const inbox = buildInbox(inputs({ queries }));
  const free = inbox.candidates.find((c) => c.question === "is pasteandsave free");
  assert.ok(free && free.answer && free.factIds.length > 0);
  const known = new Set(FACTS.map((f) => f.id));
  assert.ok(free.factIds.every((id) => known.has(id)));
  for (const f of free.factIds) assert.ok(free.answer.includes(FACTS.find((x) => x.id === f).statement), "the answer is the fact, unchanged");
  const swallow = inbox.candidates.find((c) => c.question.includes("swallow"));
  assert.equal(swallow.answer, null);
  assert.match(swallow.needs, /No checked fact/);
  assert.ok(!inbox.candidates.some((c) => c.question === "tiktok downloader"), "not a question");
  assert.ok(!inbox.candidates.some((c) => c.question === "is pasteandsave rare"), "too few searches");
});

test("a draft that breaks the writing rules is dropped, with the reason, not shown", () => {
  assert.deepEqual(writingProblems("Plain words, short sentences."), []);
  assert.ok(writingProblems("It works \u2014 fast").length);
  assert.ok(writingProblems("It works - fast").length);
  assert.ok(writingProblems("A seamless way to save").length);
  const queries = [{ query: "is it seamless - really", impressions: 100, clicks: 0, position: 5 }];
  const inbox = buildInbox(inputs({ queries }));
  assert.equal(inbox.candidates.length, 0);
  assert.equal(inbox.dropped.length, 1);
  assert.ok(inbox.dropped[0].reasons.length >= 1);
});

test("candidates come best first, are capped, and have steady ids", () => {
  const events = [...lookups("www.tiktok.com", 30, false, "UPSTREAM_BLOCKED"), ...lookups("www.youtube.com", 30, true), ...lookups("www.youtube.com", 6, false, "UPSTREAM_BLOCKED")];
  const a = buildInbox(inputs({ events }), 30);
  const b = buildInbox(inputs({ events }), 30);
  assert.deepEqual(a.candidates.map((c) => c.id), b.candidates.map((c) => c.id));
  for (let i = 1; i < a.candidates.length; i++) assert.ok(a.candidates[i - 1].score >= a.candidates[i].score);
  const many = Array.from({ length: 80 }, (_, i) => ({ query: `how do i fix problem number ${i}`, impressions: 50 + i, clicks: 0, position: 12 }));
  assert.equal(buildInbox(inputs({ queries: many }), 30).candidates.length, 30);
});

test("the queue keeps decisions: approved answers stay as approved, rejected stay rejected, drafts follow the data", () => {
  const first = buildInbox(inputs({ queries: [{ query: "is pasteandsave free", impressions: 400, clicks: 12, position: 9 }] }));
  let queue = mergeQueue([], first);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].status, "draft");
  const id = queue[0].id;

  queue = decide(queue, id, "approved", NOW);
  const approvedAnswer = queue[0].answer;
  assert.equal(queue[0].approvedAnswer, approvedAnswer);
  assert.equal(queue[0].decidedAt, NOW);

  // The next day the numbers change: the approved answer must not.
  const second = buildInbox({ ...inputs({ queries: [{ query: "is pasteandsave free", impressions: 900, clicks: 30, position: 6 }] }), now: NOW + DAY });
  queue = mergeQueue(queue, second);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].status, "approved");
  assert.equal(queue[0].approvedAnswer, approvedAnswer);
  assert.equal(queue[0].lastSeen, NOW + DAY);
  assert.match(queue[0].evidence, /900/, "the evidence line keeps up");

  queue = decide(queue, id, "rejected", NOW + 2 * DAY);
  assert.equal(queue[0].approvedAnswer, undefined, "a rejected item holds no approved text");
  queue = mergeQueue(queue, second);
  assert.equal(queue[0].status, "rejected", "a later run never reopens it");

  queue = decide(queue, id, "draft", NOW + 3 * DAY);
  assert.equal(queue[0].status, "draft");
  assert.equal(queue[0].decidedAt, undefined);
  assert.equal(decide(queue, "nope", "approved", NOW), null);
});

test("a draft nobody has seen for 30 days is dropped, a decided one never is", () => {
  const seen = buildInbox(inputs({ queries: [{ query: "is pasteandsave free", impressions: 400, clicks: 12, position: 9 }, { query: "is pasteandsave safe", impressions: 300, clicks: 12, position: 9 }] }));
  let queue = mergeQueue([], seen);
  queue = decide(queue, queue[0].id, "approved", NOW);
  const later = { generatedAt: NOW + 31 * DAY, candidates: [], dropped: [] };
  const out = mergeQueue(queue, later);
  assert.equal(out.length, 1);
  assert.equal(out[0].status, "approved");
});

// ---------------------------------------------------------------------------
// What is written down, and who may change it

test("the crawler log keeps a bot name and a path, nothing about a person", () => {
  const log = read("src/lib/crawl-log.ts");
  assert.match(log, /JSON\.stringify\(\{ t: Date\.now\(\), \.\.\.entry \}\)/);
  const proxy = read("src/proxy.ts");
  const block = proxy.slice(proxy.indexOf("logCrawl({"), proxy.indexOf("logCrawl({") + 260);
  assert.match(block, /bot: bot\.name/);
  assert.match(block, /kind: bot\.kind/);
  assert.match(block, /path: url\.pathname\.slice\(0, 120\)/);
  assert.ok(!/clientIp|x-forwarded|user-agent/i.test(block), "no address and no raw user agent are passed on");
  assert.ok(!/search|url\.href|nextUrl\.search/.test(block), "no query string");
});

test("only real pages are logged, so a bot name on a made up address fills nothing", () => {
  const proxy = read("src/proxy.ts");
  assert.match(proxy, /isDocumentRead\(request\) && \(url\.pathname\.startsWith\("\/agent"\) \|\| pageWithAgentView\(url\.pathname\)\)/);
});

test("deciding on a draft needs the admin session, and the route changes nothing else", () => {
  const route = read("src/app/api/admin/answer-queue/route.ts");
  assert.match(route, /if \(!\(await isAdmin\(\)\)\) return Response\.json\([^\n]*status: 401/);
  assert.match(route, /status: 401/);
  assert.ok(route.indexOf("await isAdmin()") < route.indexOf("request.json()"), "the session is checked before the body is read");
  const code = route.replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/fetch\(|child_process|publish|indexnow/i.test(code));
  const page = read("src/app/admin/reach/page.tsx");
  // The page signs in through openPage, before it reads anything.
  assert.ok(page.indexOf("await openPage()") > 0 && page.indexOf("await openPage()") < page.indexOf("readReach(), readQueue()"));
  const load = read("src/app/admin/load.ts").replace(/\r\n/g, "\n");
  assert.match(load, /export async function openPage\([^)]*\)[^{]*\{[^}]*\}> \{\n  await requireAdmin\(\);/);
  assert.match(page, /robots: \{ index: false, follow: false \}/);
});

test("the daily job cannot stop the SEO cycle, and the inbox never publishes", () => {
  const auto = read("src/lib/seo-autopilot.ts");
  assert.match(auto, /await runDailyReach\(\)\.catch\(\(\) => undefined\)/);
  const store = read("src/lib/inbox-store.ts");
  assert.ok(!/fetch\(|child_process|submitToIndexNow|writeFile\(path\.join\(process\.cwd\(\), "src/.test(store));
  assert.ok(!/src\/content|\.tsx?"/.test(store.replace(/import .*\n/g, "")), "it writes data files only, never source");
});

test("the first start fills the page without waiting for the next full cycle", () => {
  const auto = read("src/lib/seo-autopilot.ts").replace(/\r\n/g, "\n");
  assert.match(auto, /await runAutopilotCycle\(\);\n\s+\} else if \(!\(await readReach\(\)\)\) \{[\s\S]{0,300}?await runDailyReach\(\);\n\s+\}\n\s+\} catch/);
});

test("the admin page follows the site's rules: no green, no pill badges, no glass", () => {
  for (const f of ["src/app/admin/reach/page.tsx", "src/app/admin/reach/QueueButtons.tsx"]) {
    const src = read(f);
    assert.ok(!/\b(green|emerald|teal|lime)-\d/.test(src), `${f} has a green`);
    assert.ok(!/rounded-full|glass|backdrop-blur|bg-gradient|text-transparent|tracking-(wide|wider|widest)|uppercase/.test(src), `${f} has a banned style`);
  }
});

test("the page text follows the writing rules", () => {
  const BANNED = /\b(seamless|robust|leverage|elevate|unlock|empower|streamline|cutting.edge|revolutionis|delve|tapestry|game.changer)/i;
  for (const f of ["src/app/admin/reach/page.tsx", "src/lib/question-inbox.ts"]) {
    // The comments and the rule's own pattern name the words, so they are left out.
    const text = read(f).replace(/^\s*(\/\/|\/\*|\*).*$/gm, "").replace(/^const BANNED = .*$/m, "");
    assert.ok(!BANNED.test(text), `${f} has a stock word`);
    const strings = [...text.matchAll(/"([^"\n]{12,})"|`([^`\n]{12,})`/g)].map((m) => m[1] ?? m[2]);
    for (const s of strings) assert.ok(!/ - /.test(s) && !/[\u2013\u2014]/.test(s), `${f}: dash in "${s.slice(0, 50)}"`);
  }
});
