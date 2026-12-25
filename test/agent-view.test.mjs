// The agent view: content negotiation, who may be handed Markdown without
// asking for it, the facts record, and (when a server is running) the whole
// request matrix against it.
//
// Run the unit tests:   node --test test/agent-view.test.mjs
// Run the live matrix:  BASE_URL=http://127.0.0.1:3020 node --test test/agent-view.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { agentPath, mergeVary, negotiate, pageOfAgentPath, parseAccept, weightOf } from "../src/lib/negotiate.ts";
import {
  AGENTS,
  classifyAgent,
  clearListsForTest,
  ipInCidr,
  isVerifiedAutoAgent,
  parsePrefixList,
  setListForTest,
} from "../src/lib/agent-ips.ts";
import { CONFLICTS, FACTS, FACT_GROUPS, FACTS_VERIFIED, LIVE_SOURCES } from "../src/content/facts.ts";

const read = (p) => fs.readFileSync(path.join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");
// "Accept" as one entry of a Vary list, not the start of Accept-Encoding.
const VARY_ACCEPT = /(^|,\s*)accept\s*(,|$)/i;

// ---------------------------------------------------------------------------
// Negotiation (RFC 9110 section 12.5.1)

const pick = (accept) => {
  const c = negotiate(accept);
  return `${c.kind}${c.decisive ? "!" : "?"}`;
};

test("no Accept header, or a bare wildcard, states no preference and gets HTML", () => {
  assert.equal(pick(undefined), "html?");
  assert.equal(pick(null), "html?");
  assert.equal(pick(""), "html?");
  assert.equal(pick("*/*"), "html?");
  assert.equal(pick("text/*"), "html?");
  assert.equal(pick("text/html, text/markdown"), "html?");
  assert.equal(pick("text/html;q=0.8, text/markdown;q=0.8"), "html?");
});

test("a header that cannot be parsed is disregarded, not answered with 406", () => {
  assert.equal(pick(";;;"), "html?");
  assert.equal(pick("garbage"), "html?");
});

test("an explicit HTML or Markdown request is honoured", () => {
  assert.equal(pick("text/html"), "html!");
  assert.equal(pick("text/markdown"), "markdown!");
  assert.equal(pick("TEXT/Markdown"), "markdown!");
});

test("weights decide: Markdown at q=1 beats HTML at q=0.5", () => {
  assert.equal(pick("text/markdown;q=1, text/html;q=0.5"), "markdown!");
  assert.equal(pick("text/html;q=1, text/markdown;q=0.5"), "html!");
  assert.equal(pick("text/markdown;q=0.9, */*;q=0.1"), "markdown!");
});

test("a zero weight is an exclusion that beats a wildcard", () => {
  assert.equal(pick("text/markdown;q=0, */*;q=1"), "html!");
  assert.equal(pick("text/html;q=0, */*;q=0.5"), "markdown!");
  assert.equal(pick("text/html;q=0, text/*;q=1"), "markdown!");
});

test("a request accepting neither type, or excluding both, is 406", () => {
  assert.equal(pick("text/html;q=0, text/markdown;q=0"), "none!");
  assert.equal(pick("application/json"), "none!");
  assert.equal(pick("image/png, application/pdf"), "none!");
  assert.equal(pick("text/markdown;q=0, text/html;q=0, */*;q=0"), "none!");
});

test("a browser's usual header prefers HTML, and its trailing wildcard does not turn on Markdown", () => {
  const chrome =
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7";
  assert.equal(pick(chrome), "html!");
  assert.equal(pick("application/json, text/plain, */*"), "html?");
});

test("the most specific range decides, whatever the order", () => {
  const ranges = parseAccept("*/*;q=0.2, text/*;q=0.5, text/html;q=0.9");
  assert.equal(weightOf(ranges, "text/html"), 0.9);
  assert.equal(weightOf(ranges, "text/markdown"), 0.5);
  assert.equal(weightOf(ranges, "image/png"), 0.2);
  assert.equal(weightOf(parseAccept("application/json"), "text/html"), 0);
});

test("a malformed q drops that range, and extensions after a good q are ignored", () => {
  assert.equal(parseAccept("text/html;q=7").length, 0);
  assert.equal(parseAccept("text/html;q=-1").length, 0);
  assert.equal(parseAccept("text/html;q=abc").length, 0);
  assert.equal(parseAccept("text/html;q=0.1234").length, 0);
  assert.equal(weightOf(parseAccept("text/html;q=0.4;ext=1"), "text/html"), 0.4);
  assert.equal(weightOf(parseAccept("text/html;q=1.000"), "text/html"), 1);
  assert.equal(weightOf(parseAccept("text/html;q=0"), "text/html"), 0);
  // With nothing valid left, the header states no preference.
  assert.equal(pick("text/markdown;q=9"), "html?");
  // One bad range does not spoil the others.
  assert.equal(pick("text/markdown;q=9, text/html;q=0.5"), "html!");
});

test("agent addresses map to their page and back", () => {
  assert.equal(agentPath("/"), "/agent");
  assert.equal(agentPath("/blog/x"), "/agent/blog/x");
  assert.equal(agentPath("/es/tiktok-video-downloader"), "/agent/es/tiktok-video-downloader");
  assert.equal(pageOfAgentPath("/agent"), "/");
  assert.equal(pageOfAgentPath("/agent/"), "/");
  assert.equal(pageOfAgentPath("/agent/blog/x/"), "/blog/x");
  assert.equal(pageOfAgentPath("/agents"), null);
  assert.equal(pageOfAgentPath("/blog"), null);
});

test("Vary is merged, never overwritten or doubled", () => {
  assert.equal(mergeVary(null, "Accept"), "Accept");
  assert.equal(mergeVary("rsc, next-router-state-tree", "Accept"), "rsc, next-router-state-tree, Accept");
  assert.equal(mergeVary("Accept-Encoding, accept", "Accept"), "Accept-Encoding, accept");
  assert.equal(mergeVary("*", "Accept"), "*");
});

// ---------------------------------------------------------------------------
// Who may be handed Markdown without asking

test("addresses inside a published block match, outside do not", () => {
  assert.equal(ipInCidr("104.210.140.130", "104.210.140.128/28"), true);
  assert.equal(ipInCidr("104.210.140.144", "104.210.140.128/28"), false);
  assert.equal(ipInCidr("18.97.43.80", "18.97.43.80/32"), true);
  assert.equal(ipInCidr("18.97.43.81", "18.97.43.80/32"), false);
  assert.equal(ipInCidr("1.2.3.4", "0.0.0.0/0"), true);
  assert.equal(ipInCidr("2001:4860:4801:10::5", "2001:4860:4801:10::/64"), true);
  assert.equal(ipInCidr("2001:4860:4801:11::5", "2001:4860:4801:10::/64"), false);
  assert.equal(ipInCidr("::ffff:104.210.140.130", "::ffff:104.210.140.128/124"), true);
  // An IPv4 address never matches an IPv6 block, and junk matches nothing.
  assert.equal(ipInCidr("104.210.140.130", "2001:4860:4801:10::/64"), false);
  assert.equal(ipInCidr("not an address", "104.210.140.128/28"), false);
  assert.equal(ipInCidr("104.210.140.130", "104.210.140.128/99"), false);
});

test("the published list format is read, IPv4 and IPv6 both", () => {
  const prefixes = parsePrefixList({
    creationTime: "2026-12-11T00:04:35",
    prefixes: [{ ipv4Prefix: "104.208.184.192/28" }, { ipv6Prefix: "2001:db8::/32" }, {}, null],
  });
  assert.deepEqual(prefixes, ["104.208.184.192/28", "2001:db8::/32"]);
  assert.deepEqual(parsePrefixList({}), []);
  assert.deepEqual(parsePrefixList(null), []);
});

const CHATGPT_UA =
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot";

test("a user requested fetcher is verified only when its address is on its maker's list", () => {
  clearListsForTest();
  setListForTest("chatgpt-user", ["104.210.140.128/28"]);
  assert.equal(isVerifiedAutoAgent(CHATGPT_UA, "104.210.140.130")?.id, "chatgpt-user");
  // The same name from anywhere else is just a visitor with a typed user agent.
  assert.equal(isVerifiedAutoAgent(CHATGPT_UA, "203.0.113.9"), null);
  assert.equal(isVerifiedAutoAgent(CHATGPT_UA, null), null);
});

test("an agent whose list is not loaded, or is stale beyond a week, is not verified", () => {
  clearListsForTest();
  assert.equal(isVerifiedAutoAgent(CHATGPT_UA, "104.210.140.130"), null);
  setListForTest("chatgpt-user", ["104.210.140.128/28"], Date.now() - 8 * 24 * 60 * 60 * 1000);
  assert.equal(isVerifiedAutoAgent(CHATGPT_UA, "104.210.140.130"), null);
});

test("search indexers, training crawlers and unverifiable agents keep the HTML page", () => {
  clearListsForTest();
  setListForTest("oai-searchbot", ["104.210.140.128/28"]);
  setListForTest("gptbot", ["104.210.140.128/28"]);
  const search = "Mozilla/5.0; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot";
  const train = "Mozilla/5.0; compatible; GPTBot/1.4; +https://openai.com/gptbot";
  const claude = "Mozilla/5.0; compatible; Claude-User/1.0";
  assert.equal(isVerifiedAutoAgent(search, "104.210.140.130"), null);
  assert.equal(isVerifiedAutoAgent(train, "104.210.140.130"), null);
  assert.equal(isVerifiedAutoAgent(claude, "104.210.140.130"), null);
  assert.equal(classifyAgent("Mozilla/5.0 Googlebot/2.1"), null);
  assert.equal(isVerifiedAutoAgent("Mozilla/5.0 Googlebot/2.1", "66.249.66.1"), null);
});

test("every automatic agent has a published address list to verify against", () => {
  for (const a of AGENTS.filter((x) => x.autoMarkdown)) {
    assert.ok(a.list?.startsWith("https://"), `${a.id} needs a first party list`);
    assert.equal(a.role, "user-fetch", `${a.id}: only user requested fetchers are routed automatically`);
  }
  for (const a of AGENTS) assert.ok(a.source.startsWith("https://"), `${a.id} names its documentation`);
});

// ---------------------------------------------------------------------------
// The facts record

test("every fact names its source, scope, check date and recheck trigger", () => {
  const ids = new Set();
  for (const f of FACTS) {
    assert.ok(!ids.has(f.id), `duplicate id ${f.id}`);
    ids.add(f.id);
    for (const k of ["statement", "source", "scope", "refresh"]) assert.ok(f[k] && f[k].length > 8, `${f.id}.${k}`);
    assert.match(f.verified, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Date.parse(f.verified) <= Date.now() + 24 * 60 * 60 * 1000, `${f.id} is dated in the future`);
    assert.ok(FACT_GROUPS.some((g) => g.key === f.group), `${f.id} has an unknown group`);
  }
  assert.match(FACTS_VERIFIED, /^\d{4}-\d{2}-\d{2}$/);
});

test("the facts follow the site's writing rules: plain, no dashes, never claiming no ads", () => {
  const all = JSON.stringify([FACTS, CONFLICTS, LIVE_SOURCES.map((l) => l.answers)]);
  assert.doesNotMatch(all, /[–—]/, "no en or em dashes");
  assert.doesNotMatch(all, /\s-\s/, "no spaced hyphens");
  assert.doesNotMatch(all, /\bno ads\b|\bad free\b|\bwithout ads\b/i);
  assert.doesNotMatch(all, /\b(seamless|leverage|unlock|elevate|robust)\b/i);
});

test("the limits stated as facts are the constants in the code", () => {
  const sticker = read("src/lib/sticker-clip.ts");
  const codes = read("src/lib/sticker-codes.ts");
  const conc = read("src/lib/concurrency.ts");
  const jobs = read("src/app/api/jobs/route.ts");
  const text = (id) => FACTS.find((f) => f.id === id).statement;
  assert.match(sticker, /STICKER_MIN_SECONDS = 1;/);
  assert.match(sticker, /STICKER_MAX_SECONDS = 10;/);
  assert.match(text("sticker-length"), /1 to 10 seconds/);
  assert.match(sticker, /STICKER_UPLOAD_MAX_BYTES = 80 \* 1024 \* 1024/);
  assert.match(sticker, /DUB_UPLOAD_MAX_BYTES = 8 \* 1024 \* 1024/);
  assert.match(text("sticker-upload"), /80 MB/);
  assert.match(text("sticker-upload"), /8 MB/);
  assert.match(codes, /STICKERS_PER_DAY = 5;/);
  assert.match(text("sticker-daily"), /5 stickers a day/);
  assert.match(codes, /STICKER_CODE_TTL_MS = 60 \* 60 \* 1000/);
  assert.match(text("sticker-code"), /one hour/);
  assert.match(conc, /MAX_JOBS_PER_VISITOR = 2;/);
  assert.match(jobs, /rateLimit\(`jobs:\$\{clientIp\(request\)\}`, 12, 60_000\)/);
  assert.match(text("rate"), /12 download requests a minute/);
  assert.match(text("rate"), /2 downloads running at once/);
});

test("the sticker pages' own prose says the same numbers as the facts and the code", () => {
  // The human page and the agent view print the same guide text. This is what
  // stops that text, the facts and the code from drifting apart: change one
  // number and a test names every other place that has to change with it.
  const audio = read("src/content/audio-sticker-guide.ts");
  const voice = read("src/content/voice-sticker-guide.ts");
  const maker = read("src/components/StickerMaker.tsx");
  const page = read("src/app/whatsapp-audio-sticker-maker/page.tsx");
  assert.match(audio, /Five WhatsApp stickers a day/, "audio guide: stickers a day");
  assert.match(voice, /five WhatsApp stickers a day/, "voice guide: stickers a day");
  assert.match(maker, /you can make 5 stickers a day/, "maker: stickers a day");
  assert.match(audio, /from 1 to 10 seconds/, "audio guide: length");
  assert.match(page, /up to 10 seconds/, "audio page: length");
  for (const [name, text] of [["audio", audio], ["voice", voice]]) {
    assert.match(text, /up to 8 MB/, `${name} guide: audio upload`);
    assert.match(text, /one hour/, `${name} guide: how long a sticker waits`);
  }
  assert.match(audio, /Only the first 11 seconds are used/);
  assert.match(audio, /Each code works once, for one hour/);
});

test("the printed parts of a fact never name a file in the repo, and code derived limits say where they live", () => {
  const internalPath = /\bsrc\/|\.tsx?\b|\.mjs\b|node_modules|\/opt\/|\/var\/|ecosystem|BOT_NUMBER/;
  for (const f of FACTS) {
    for (const k of ["statement", "source", "scope", "refresh"]) {
      assert.doesNotMatch(f[k], internalPath, `${f.id}.${k} is printed on a public page`);
    }
  }
  for (const f of FACTS.filter((x) => /constants|MAX_|STICKER|DUB_/.test(x.internal ?? ""))) {
    assert.match(f.internal, /src\//, `${f.id}.internal names its file`);
  }
  for (const id of ["rate", "sticker-length", "sticker-upload", "sticker-daily", "sticker-code"]) {
    assert.ok(FACTS.find((f) => f.id === id).internal, `${id} says which code enforces it`);
  }
  for (const c of CONFLICTS) for (const k of ["claim", "found", "needed"]) assert.doesNotMatch(c[k], internalPath, c.id);
});

test("a claim that disagrees with an outside source is listed, not stated as fact", () => {
  const open = CONFLICTS.filter((c) => c.status === "open").map((c) => c.id);
  assert.ok(open.includes("sound-sticker-rollout"));
  assert.ok(open.includes("no-limits-wording"));
  // The fact about sound says it depends on the app, and never says the beta is the only place.
  const s = FACTS.find((f) => f.id === "sticker-sound-support").statement;
  assert.match(s, /depends on the WhatsApp app/);
  assert.doesNotMatch(s, /beta/i);
});

test("the supported site count in the facts is the count of the generated list", async () => {
  const { SITES, GENERATED, YTDLP_VERSION } = await import("../src/content/supported-sites.ts");
  const fact = FACTS.find((f) => f.id === "sites-count").statement;
  assert.ok(fact.includes(SITES.length.toLocaleString("en-US")), `facts say ${SITES.length}`);
  assert.ok(fact.includes(YTDLP_VERSION));
  assert.ok(GENERATED);
});

test("the live status link is the real route and is allowed in robots.txt", () => {
  const live = LIVE_SOURCES.find((l) => l.id === "sticker-bot");
  assert.equal(live.url, "https://pasteandsave.com/api/sticker/status");
  assert.ok(fs.existsSync(path.join(process.cwd(), "src/app/api/sticker/status/route.ts")));
  assert.match(read("src/app/robots.ts"), /allow: \["\/", "\/api\/sticker\/status", "\/api\/status", "\/api\/facts"\]/);
});

// ---------------------------------------------------------------------------
// The wiring

test("proxy.ts never rewrites, always drops a client's x-agent-view, and routes only document reads", () => {
  const proxy = read("src/proxy.ts");
  assert.doesNotMatch(proxy, /NextResponse\.rewrite\(/);
  assert.match(proxy, /headers\.delete\("x-agent-view"\)/);
  assert.match(proxy, /isDocumentRead\(request\) \? pageWithAgentView\(url\.pathname\) : null/);
  assert.match(proxy, /choice\.kind === "none"\) return notAcceptable/);
  assert.match(proxy, /response\.headers\.append\("Link", alternateLink\(agentPage\)\)/);
  // Markdown for an agent that said nothing needs the switch, and verification.
  assert.match(proxy, /AUTO_AGENT_VIEW = process\.env\.AGENT_AUTO_VIEW === "1"/);
  assert.match(proxy, /!choice\.decisive && AUTO_AGENT_VIEW && isVerifiedAutoAgent/);
});

test("next.config rewrites a marked request to the agent view, and only that one", () => {
  const cfg = read("next.config.ts");
  assert.match(cfg, /has: \[\{ type: "header", key: "x-agent-view", value: "\(negotiated\|verified\)" \}\]/);
  assert.match(cfg, /destination: "\/agent\/:path\*"/);
});

test("the agent route answers with Markdown, its own validator and a canonical link, and merges Vary", () => {
  const route = read("src/app/agent/[[...path]]/route.ts");
  assert.match(route, /text\/markdown; charset=utf-8/);
  assert.match(route, /`"md-\$\{/);
  assert.match(route, /rel="canonical"/);
  assert.match(route, /mergeVary\(headers\.get\("Vary"\), "Accept"\)/);
  assert.match(route, /export async function HEAD/);
  assert.match(route, /status: 304/);
  // A response chosen from who is asking, not from Accept, is never shared.
  assert.match(route, /mode === "verified"/);
  assert.match(route, /mergeVary\(headers\.get\("Vary"\), "User-Agent"\)/);
  assert.match(route, /"Cache-Control", "private, no-store"/);
  assert.match(read("src/proxy.ts"), /choice\.kind === "markdown" \? "negotiated" : "verified"/);
});

test("every page with an agent view links to it from its head", () => {
  for (const [file, needle] of [
    ["src/i18n/meta.ts", "types: agentAlternate(path, locale)"],
    ["src/app/[tool]/page.tsx", "types: agentAlternate(path)"],
    ["src/app/blog/page.tsx", 'types: agentAlternate("/blog")'],
    ["src/app/blog/[slug]/page.tsx", "types: agentAlternate(path)"],
    ["src/components/StickerPage.tsx", "types: agentAlternate(c.path)"],
    ["src/app/supported-sites/page.tsx", 'types: agentAlternate("/supported-sites")'],
    ["src/app/assistant-tools/page.tsx", 'types: agentAlternate("/assistant-tools")'],
  ]) {
    assert.ok(read(file).includes(needle), `${file} should contain ${needle}`);
  }
});

// ---------------------------------------------------------------------------
// The live matrix, when a server is running

const BASE = process.env.BASE_URL;
const live = BASE ? test : test.skip;

const get = (p, headers = {}, method = "GET") => fetch(BASE + p, { method, headers, redirect: "manual" });
const POST_PATH = "/blog/video-quality-explained";
const MD = "text/markdown";

live("no Accept and */* get HTML that no cache may keep, with a link to the Markdown version", async () => {
  for (const accept of [undefined, "*/*", "text/html", "text/markdown;q=0, */*;q=1"]) {
    const r = await get(POST_PATH, accept ? { accept } : {});
    assert.equal(r.status, 200, `accept ${accept}`);
    assert.match(r.headers.get("content-type"), /^text\/html/, `accept ${accept}`);
    // Next replaces Vary on pages, so isolation rests on no-store, not on Vary.
    assert.match(r.headers.get("cache-control") ?? "", /no-store/, `accept ${accept}: Cache-Control`);
    assert.match(r.headers.get("link") ?? "", /<\/agent\/blog\/video-quality-explained>; rel="alternate"; type="text\/markdown"/);
    await r.arrayBuffer();
  }
});

live("Markdown is served at the page's own address when it is asked for", async () => {
  for (const accept of [MD, "text/markdown;q=1, text/html;q=0.5", "text/html;q=0, */*;q=0.5"]) {
    const r = await get(POST_PATH, { accept });
    assert.equal(r.status, 200, accept);
    assert.equal(r.headers.get("content-type"), "text/markdown; charset=utf-8", accept);
    assert.match(r.headers.get("vary") ?? "", VARY_ACCEPT, `${accept}: Vary`);
    assert.match(r.headers.get("etag") ?? "", /^"md-[0-9a-f]{24}"$/);
    assert.match(r.headers.get("link") ?? "", /<https:\/\/pasteandsave\.com\/blog\/video-quality-explained>; rel="canonical"/);
    const body = await r.text();
    assert.match(body, /^# Video Quality Explained/);
    assert.match(body, /Agent view of https:\/\/pasteandsave\.com\/blog\/video-quality-explained/);
  }
});

live("a request that accepts neither type is 406, naming where the Markdown is", async () => {
  for (const accept of ["text/html;q=0, text/markdown;q=0", "application/json"]) {
    const r = await get(POST_PATH, { accept });
    assert.equal(r.status, 406, accept);
    assert.match(r.headers.get("vary") ?? "", VARY_ACCEPT);
    assert.match(await r.text(), /\/agent\/blog\/video-quality-explained/);
  }
});

live("the explicit agent address works for anyone, whatever they accept", async () => {
  for (const accept of [undefined, "text/html", "application/json", "*/*"]) {
    const r = await get("/agent/blog/video-quality-explained", accept ? { accept } : {});
    assert.equal(r.status, 200, `accept ${accept}`);
    assert.equal(r.headers.get("content-type"), "text/markdown; charset=utf-8");
    assert.doesNotMatch(r.headers.get("vary") ?? "", VARY_ACCEPT, "an explicit address is not negotiated");
    await r.arrayBuffer();
  }
});

live("GET and HEAD agree, and the validator revalidates", async () => {
  const g = await get(POST_PATH, { accept: MD });
  const body = await g.text();
  const h = await get(POST_PATH, { accept: MD }, "HEAD");
  assert.equal(h.status, 200);
  assert.equal(h.headers.get("etag"), g.headers.get("etag"));
  assert.equal(h.headers.get("content-type"), g.headers.get("content-type"));
  assert.equal(Number(h.headers.get("content-length")), Buffer.byteLength(body));
  assert.equal((await h.text()).length, 0);
  const again = await get(POST_PATH, { accept: MD, "if-none-match": g.headers.get("etag") });
  assert.equal(again.status, 304);
  await again.arrayBuffer();
});

live("an HTML request is never validated by the Markdown validator", async () => {
  const g = await get(POST_PATH, { accept: MD });
  const etag = g.headers.get("etag");
  await g.arrayBuffer();
  const r = await get(POST_PATH, { accept: "text/html", "if-none-match": etag });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /^text\/html/);
  assert.notEqual(r.headers.get("etag"), etag);
  await r.arrayBuffer();
});

live("a client cannot switch the view on by sending the internal header", async () => {
  const r = await get(POST_PATH, { accept: "text/html", "x-agent-view": "negotiated" });
  assert.match(r.headers.get("content-type"), /^text\/html/);
  await r.arrayBuffer();
  const api = await get("/api/health", { "x-agent-view": "negotiated" });
  assert.notEqual(api.status, 404, "the API is not rewritten into /agent");
  await api.arrayBuffer();
});

live("translated pages answer in their language, and unknown pages stay 404", async () => {
  const es = await get("/es/tiktok-video-downloader", { accept: MD });
  assert.equal(es.status, 200);
  assert.equal(es.headers.get("content-language"), "es");
  assert.match(await es.text(), /Language: es/);
  const missing = await get("/blog/no-such-post", { accept: MD });
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get("content-type"), /^text\/html/, "the normal 404 page, not Markdown");
  await missing.arrayBuffer();
  const none = await get("/agent/blog/no-such-post");
  assert.equal(none.status, 404);
  await none.arrayBuffer();
});

live("routes without an agent view, and every non-page route, are untouched", async () => {
  for (const p of ["/terms", "/privacy", "/extension"]) {
    const r = await get(p, { accept: "application/json" });
    assert.equal(r.status, 200, `${p} has no agent view, so it is never 406`);
    assert.match(r.headers.get("content-type"), /^text\/html/);
    assert.doesNotMatch(r.headers.get("vary") ?? "", VARY_ACCEPT);
    await r.arrayBuffer();
  }
  for (const [p, type] of [
    ["/robots.txt", /^text\/plain/],
    ["/sitemap.xml", /xml/],
    ["/api/sticker/status", /json/],
  ]) {
    const r = await get(p, { accept: MD });
    assert.match(r.headers.get("content-type"), type, p);
    await r.arrayBuffer();
  }
});

live("the sitemap lists canonical pages only, none of the agent addresses", async () => {
  const xml = await (await get("/sitemap.xml")).text();
  assert.doesNotMatch(xml, /\/agent\b/);
});

live("no agent page prints anything private: paths, secrets, addresses, emails or phone numbers", async () => {
  const home = await (await get("/", { accept: MD })).text();
  const addresses = [...home.matchAll(/^\* (https:\/\/pasteandsave\.com\S*) \(agent view:/gm)].map((m) => m[1]);
  const pages = ["/agent/facts", ...addresses.map((u) => u.replace("https://pasteandsave.com", "") || "/")];
  const forbidden = [
    [/\bsrc\//, "repo path"],
    [/node_modules|\.next\b|ecosystem|\.env\b|BOT_NUMBER|wabot|\/opt\/|\/var\/lib|C:\\/i, "server or build detail"],
    [/\b(127\.0\.0\.1|localhost|169\.58\.39\.246|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)\b/, "internal address"],
    [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/, "email address"],
    [/(?<![\d.])\+?\d[\d\s-]{9,}\d(?![\d.])/, "phone like number"],
    // The words alone are fine: the safety guides say "we never ask for your
    // password" and Pinterest has "secret boards". A value being assigned is not.
    [/\b(password|passwd|secret|api[_ -]?key|token)\s*[:=]\s*\S+/i, "credential assignment"],
    [/\bbearer\s+[A-Za-z0-9._~+\/-]{16,}/i, "bearer token"],
    [/\b(sk|pk)_(live|test)_\w+|AKIA[0-9A-Z]{12,}|eyJ[A-Za-z0-9_-]{20,}/, "token"],
  ];
  assert.ok(pages.length > 40, `scanned ${pages.length} pages`);
  for (const p of pages) {
    const text = await (await get(p, { accept: MD })).text();
    for (const [re, what] of forbidden) {
      const m = re.exec(text);
      assert.equal(m, null, `${p} prints a ${what}: ${m?.[0]}`);
    }
  }
});

live("the home agent view is an index of every page with one, and of the facts", async () => {
  const body = await (await get("/", { accept: MD })).text();
  assert.match(body, /## Pages with an agent view/);
  assert.match(body, /\(agent view: https:\/\/pasteandsave\.com\/agent\/blog\/video-quality-explained\)/);
  assert.match(body, /agent\/facts/);
  const facts = await (await get("/agent/facts")).text();
  for (const f of FACTS) assert.ok(facts.includes(f.statement), `facts page carries ${f.id}`);
  assert.match(facts, /## Open questions/);
});

live("the sticker page carries the limits, the live status link and the offline caveat", async () => {
  const md = await (await get("/whatsapp-audio-sticker-maker", { accept: MD })).text();
  assert.match(md, /api\/sticker\/status/);
  assert.match(md, /1 to 10 seconds/);
  assert.match(md, /5 stickers a day/);
  assert.match(md, /works once and for one hour/);
  assert.match(md, /Everyone in the WhatsApp group can see the phone numbers/);
  // The page body still carries the beta wording that WABetaInfo has overtaken,
  // so the disputed claim must be flagged on the same page, not only on /agent/facts.
  assert.match(md, /## Open questions on this page/);
  assert.match(md, /rolling sound stickers out in its Android beta on 25 November 2026/);
  assert.match(md, /WABetaInfo reported on 29 November 2026/);
  assert.match(md, /Whether a finished sticker plays its sound depends on the WhatsApp app/);
  for (const p of ["/", "/tiktok-video-downloader"]) {
    const t = await (await get(p, { accept: MD })).text();
    assert.match(t, /## Open questions on this page/, p);
    assert.match(t, /Several downloader pages say the tool has no limits/, p);
  }
});

live("every page with an agent view has one that names its own address and matches its headline", async () => {
  const home = await (await get("/", { accept: MD })).text();
  const addresses = [...home.matchAll(/^\* (https:\/\/pasteandsave\.com\S*) \(agent view:/gm)].map((m) => m[1]);
  assert.ok(addresses.length > 40, `found ${addresses.length} pages`);
  const squash = (s) => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
  for (const url of addresses) {
    const p = url.replace("https://pasteandsave.com", "") || "/";
    const md = await get(p, { accept: MD });
    assert.equal(md.status, 200, p);
    const text = await md.text();
    assert.ok(text.includes(`Agent view of ${url}.`), `${p} names its canonical address`);
    const html = await (await get(p, { accept: "text/html", "sec-fetch-dest": "document", "user-agent": "Googlebot/2.1" })).text();
    const h1 = squash(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "");
    const first = squash(text.split("\n")[0].replace(/^# /, ""));
    assert.ok(h1.length > 0, `${p} has an h1`);
    // The supported sites page puts its count in the title and the headline differently.
    if (p !== "/supported-sites" && !p.startsWith("/blog/")) assert.equal(first, h1, `${p}: headline matches`);
    if (p.startsWith("/blog/")) assert.equal(first, h1, `${p}: headline matches`);
  }
});

// ---------------------------------------------------------------------------
// The opt in path: a verified agent that states no preference gets Markdown.
// Needs a server started with AGENT_AUTO_VIEW=1. The address comes from the
// maker's own published list, so the test needs the network.
//
// AUTO_URL=http://127.0.0.1:3021 node --test test/agent-view.test.mjs

const AUTO = process.env.AUTO_URL;
const auto = AUTO ? test : test.skip;
const CHATGPT_USER = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot";
const SEARCH_BOT = "Mozilla/5.0; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot";

async function listedAddress(url) {
  const list = await (await fetch(url)).json();
  const cidr = list.prefixes.find((p) => p.ipv4Prefix).ipv4Prefix;
  const o = cidr.split("/")[0].split(".").map(Number);
  o[3] += 1;
  return o.join(".");
}

auto("a verified user fetcher with no stated preference gets Markdown that no cache may share", async () => {
  const ip = await listedAddress("https://openai.com/chatgpt-user.json");
  const path = "/whatsapp-audio-sticker-maker";
  const ask = (headers) => fetch(AUTO + path, { headers: { "x-forwarded-for": ip, ...headers } });
  // The address lists load in the background after the process's first request.
  let r;
  for (let i = 0; i < 8; i++) {
    r = await ask({ "user-agent": CHATGPT_USER });
    if ((r.headers.get("content-type") ?? "").startsWith("text/markdown")) break;
    await r.arrayBuffer();
    await new Promise((res) => setTimeout(res, 2000));
  }
  assert.equal(r.headers.get("content-type"), "text/markdown; charset=utf-8");
  assert.match(r.headers.get("vary") ?? "", VARY_ACCEPT);
  assert.match(r.headers.get("vary") ?? "", /(^|,\s*)user-agent\s*(,|$)/i);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  await r.arrayBuffer();

  // A stated preference for HTML always wins, even from a verified agent.
  for (const accept of ["text/html", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"]) {
    const h = await ask({ "user-agent": CHATGPT_USER, accept });
    assert.match(h.headers.get("content-type"), /^text\/html/, accept);
    await h.arrayBuffer();
  }
  // A wildcard states no preference, so the verified agent still gets Markdown.
  const w = await ask({ "user-agent": CHATGPT_USER, accept: "*/*" });
  assert.match(w.headers.get("content-type"), /^text\/markdown/);
  await w.arrayBuffer();
});

auto("the same name from the wrong address, search indexers and other crawlers keep HTML", async () => {
  const ip = await listedAddress("https://openai.com/chatgpt-user.json");
  const path = "/whatsapp-audio-sticker-maker";
  const html = async (headers, label) => {
    const r = await fetch(AUTO + path, { headers });
    assert.match(r.headers.get("content-type"), /^text\/html/, label);
    await r.arrayBuffer();
  };
  await html({ "user-agent": CHATGPT_USER, "x-forwarded-for": "203.0.113.9" }, "wrong address");
  // nginx appends the real peer last. A forged first hop must not count.
  await html({ "user-agent": CHATGPT_USER, "x-forwarded-for": `${ip}, 203.0.113.9` }, "forged first hop");
  await html({ "user-agent": CHATGPT_USER }, "no address at all");
  await html({ "user-agent": SEARCH_BOT, "x-forwarded-for": await listedAddress("https://openai.com/searchbot.json") }, "search indexer");
  await html({ "user-agent": "Mozilla/5.0; compatible; Claude-User/1.0", "x-forwarded-for": ip }, "no published list");
  await html({ "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "x-forwarded-for": "66.249.66.1" }, "Googlebot");
});
