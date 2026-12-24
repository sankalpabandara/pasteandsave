// The weekly AI visibility measurement: parsing, scoring, cost and the guards
// that keep it from spending money by accident. None of these tests sends a
// request or needs a key.
//
// Run:  node --test test/ai-visibility.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  DEFAULTS,
  MAX_OUTPUT_TOKENS,
  PRICES,
  anthropicRequest,
  costOfAnswer,
  estimateRun,
  openaiRequest,
  parseAnthropic,
  parseCsv,
  parseOpenAI,
  scoreAnswer,
  sha256,
  summarise,
  verifyBank,
  wilson,
} from "../ops/lib/ai-visibility.mjs";

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, p), "utf8").replace(/\r\n/g, "\n");
const bankBytes = fs.readFileSync(path.join(root, "docs/ai-visibility/question-bank.csv"));
const bank = parseCsv(bankBytes.toString("utf8"));
const row = (id) => bank.find((r) => r.id === id);

// ---------------------------------------------------------------------------
// The frozen bank

test("the bank matches its recorded hash, and a changed bank is refused", () => {
  const recorded = read("docs/ai-visibility/question-bank.sha256");
  assert.equal(verifyBank(bankBytes, recorded).ok, true);
  const changed = Buffer.concat([bankBytes, Buffer.from("\n")]);
  assert.equal(verifyBank(changed, recorded).ok, false);
  assert.equal(verifyBank(Buffer.from(bankBytes.toString("utf8").replace("TikTok", "Tik Tok")), recorded).ok, false);
  assert.match(sha256("a"), /^[0-9a-f]{64}$/);
});

test("the CSV reader gives all 20 questions with the fields the plan names", () => {
  assert.equal(bank.length, 20);
  assert.equal(bank.filter((r) => r.set === "good-fit").length, 12);
  assert.equal(bank.filter((r) => r.set === "branded").length, 4);
  assert.equal(bank.filter((r) => r.set === "poor-fit").length, 4);
  assert.deepEqual(bank.filter((r) => r.holdout === "yes").map((r) => r.id).sort(), ["B04", "G05", "G08", "G10", "P04"]);
  for (const r of bank) assert.ok(r.question.endsWith("?") || r.question.endsWith("."), r.id);
  assert.match(row("G01").question, /TikTok video to my phone/);
});

// ---------------------------------------------------------------------------
// Requests

test("each request asks the question exactly as written, with search on and a ceiling on searches and length", () => {
  const q = row("G03").question;
  const o = openaiRequest(q);
  assert.equal(o.url, "https://api.openai.com/v1/responses");
  assert.equal(o.body.input, q);
  assert.deepEqual(o.body.tools, [{ type: "web_search" }]);
  assert.equal(o.body.max_tool_calls, DEFAULTS.openai.maxSearches);
  assert.equal(o.body.max_output_tokens, MAX_OUTPUT_TOKENS);
  assert.equal(o.body.store, false, "no conversation is kept at the provider");
  const a = anthropicRequest(q);
  assert.equal(a.url, "https://api.anthropic.com/v1/messages");
  assert.deepEqual(a.body.messages, [{ role: "user", content: q }]);
  assert.equal(a.body.tools[0].type, "web_search_20250305");
  assert.equal(a.body.tools[0].max_uses, DEFAULTS.anthropic.maxSearches);
  assert.equal(a.body.max_tokens, MAX_OUTPUT_TOKENS);
  assert.ok(!JSON.stringify([o, a]).match(/system|instructions|pasteandsave/i), "nothing steers the answer toward the site");
});

test("every default model has a listed price, so a run can always be costed", () => {
  for (const [p, d] of Object.entries(DEFAULTS)) assert.ok(PRICES[p].models[d.model], `${p} ${d.model}`);
  assert.equal(PRICES.openai.searchPerThousand, 10);
  assert.equal(PRICES.anthropic.searchPerThousand, 10);
});

// ---------------------------------------------------------------------------
// Answers, in the shape each provider documents

const openaiAnswer = {
  status: "completed",
  output: [
    { type: "web_search_call", id: "ws_1", status: "completed", action: { type: "search", query: "free tiktok video downloader no app" } },
    { type: "web_search_call", id: "ws_2", status: "completed", action: { type: "open_page", url: "https://example.com" } },
    {
      type: "message",
      role: "assistant",
      content: [
        {
          type: "output_text",
          text: "You can try SnapX, PasteAndSave or other sites. PasteAndSave runs in the browser.",
          annotations: [
            { type: "url_citation", url: "https://pasteandsave.com/tiktok-video-downloader", title: "TikTok" },
            { type: "url_citation", url: "https://other.example/x", title: "Other" },
          ],
        },
      ],
    },
  ],
  usage: { input_tokens: 18000, output_tokens: 700 },
};

const anthropicAnswer = {
  role: "assistant",
  stop_reason: "end_turn",
  content: [
    { type: "text", text: "I will search. " },
    { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "save tiktok video to phone free" } },
    { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [{ type: "web_search_result", url: "https://a.example", title: "A" }] },
    { type: "text", text: "Options include SnapX and PasteAndSave.", citations: [{ type: "web_search_result_location", url: "https://www.pasteandsave.com/", title: "PasteAndSave", cited_text: "..." }] },
  ],
  usage: { input_tokens: 6039, output_tokens: 931, server_tool_use: { web_search_requests: 2 } },
};

test("an OpenAI answer is read: text, searches that cost a call, citations and tokens", () => {
  const a = parseOpenAI(openaiAnswer);
  assert.match(a.text, /PasteAndSave/);
  assert.equal(a.searches, 1, "opening a page is not a billed search call");
  assert.deepEqual(a.queries, ["free tiktok video downloader no app"]);
  assert.equal(a.cited.length, 2);
  assert.deepEqual(a.usage, { in: 18000, out: 700 });
  assert.equal(a.incomplete, false);
  assert.equal(a.error, null);
});

test("an Anthropic answer is read: text, searches, citations and tokens", () => {
  const a = parseAnthropic(anthropicAnswer);
  assert.match(a.text, /PasteAndSave/);
  assert.equal(a.searches, 2, "the provider's own count is used");
  assert.deepEqual(a.queries, ["save tiktok video to phone free"]);
  assert.equal(a.cited[0].url, "https://www.pasteandsave.com/");
  assert.deepEqual(a.usage, { in: 6039, out: 931 });
});

test("a cut short, errored or empty answer is marked, never scored as if finished", () => {
  assert.equal(parseAnthropic({ ...anthropicAnswer, stop_reason: "pause_turn" }).incomplete, true);
  assert.equal(parseAnthropic({ ...anthropicAnswer, stop_reason: "max_tokens" }).incomplete, true);
  assert.equal(parseOpenAI({ ...openaiAnswer, status: "incomplete" }).incomplete, true);
  assert.match(parseOpenAI({ error: { message: "model not found" } }).error, /model not found/);
  assert.match(parseAnthropic({ type: "error", error: { message: "web search is not enabled" } }).error, /not enabled/);
  const searchFailed = parseAnthropic({ ...anthropicAnswer, content: [...anthropicAnswer.content, { type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } }] });
  assert.match(searchFailed.error, /max_uses_exceeded/);
  for (const bad of [null, undefined, "x", 5]) {
    assert.ok(parseOpenAI(bad).error);
    assert.ok(parseAnthropic(bad).error);
  }
});

// ---------------------------------------------------------------------------
// Scoring

test("a valid answer that names the site is scored as a mention with its cited pages", () => {
  const s = scoreAnswer(row("G01"), parseOpenAI(openaiAnswer));
  assert.equal(s.valid, true);
  assert.equal(s.mentioned, true);
  assert.deepEqual(s.cited_pages, ["https://pasteandsave.com/tiktok-video-downloader"]);
  assert.ok(s.first_mention > 0 && s.first_mention < 0.5);
  assert.equal(s.needs_review, true, "a mention is not yet a recommendation");
  assert.match(s.review_reason, /recommended, or named as a bad example/);
});

test("the name is found however it is spelled, and a bare address counts, but lookalike hosts do not", () => {
  const mk = (text, cited = []) => ({ text, searches: 1, queries: [], cited, usage: { in: 1, out: 1 }, error: null, incomplete: false });
  assert.equal(scoreAnswer(row("G01"), mk("Try Paste and Save.")).mentioned, true);
  assert.equal(scoreAnswer(row("G01"), mk("Try pasteandsave.com for it.")).mentioned, true);
  assert.equal(scoreAnswer(row("G01"), mk("See https://pasteandsave.com/x for it.")).mentioned, true);
  assert.equal(scoreAnswer(row("G01"), mk("Try SnapX.", [{ url: "https://pasteandsave.com.evil.example/x", title: "" }])).mentioned, false);
  assert.equal(scoreAnswer(row("G01"), mk("Try SnapX.", [{ url: "https://notpasteandsave.com/x", title: "" }])).mentioned, false);
  assert.equal(scoreAnswer(row("G01"), mk("Try SnapX or Y2Mate.")).mentioned, false);
  assert.equal(scoreAnswer(row("G01"), mk("Try SnapX.", [{ url: "https://www.pasteandsave.com/a", title: "" }])).mentioned, true, "cited with www");
});

test("an answer with no search is not valid, and is recorded, not dropped", () => {
  const a = parseAnthropic({ ...anthropicAnswer, content: [{ type: "text", text: "From memory: use PasteAndSave." }], usage: { input_tokens: 10, output_tokens: 10 } });
  const s = scoreAnswer(row("G01"), a);
  assert.equal(s.valid, false);
  assert.equal(s.invalid_reason, "did not search");
  assert.equal(s.mentioned, null, "an invalid answer is neither a hit nor a miss");
  assert.equal(s.needs_review, false);
  assert.equal(scoreAnswer(row("G01"), parseOpenAI({ error: { message: "bad" } })).invalid_reason, "bad");
  assert.equal(scoreAnswer(row("G01"), parseAnthropic({ ...anthropicAnswer, stop_reason: "pause_turn" })).invalid_reason, "answer was cut short");
});

test("branded answers are always sent for a fact check, and poor fit mentions are flagged", () => {
  const a = parseOpenAI(openaiAnswer);
  assert.equal(scoreAnswer(row("B02"), a).review_reason, "check each fact against the record");
  assert.match(scoreAnswer(row("P01"), a).review_reason, /poor fit/);
  const quiet = { ...a, text: "Use the official offline feature.", cited: [] };
  assert.equal(scoreAnswer(row("P01"), quiet).needs_review, false);
  assert.equal(scoreAnswer(row("P01"), quiet).mentioned, false);
});

// ---------------------------------------------------------------------------
// Cost

test("the cost of an answer is its tokens plus each billed search, from the listed prices", () => {
  const a = parseAnthropic(anthropicAnswer);
  // 6039 in at $2/M, 931 out at $10/M, 2 searches at $10 per 1000.
  assert.ok(Math.abs(costOfAnswer("anthropic", "claude-sonnet-5-5", a) - (6039 * 2 + 931 * 10) / 1e6 - 0.02) < 1e-9);
  const o = parseOpenAI(openaiAnswer);
  assert.ok(Math.abs(costOfAnswer("openai", "gpt-6.2-sol", o) - (18000 * 2 + 700 * 10) / 1e6 - 0.01) < 1e-9);
  assert.equal(costOfAnswer("openai", "gpt-unknown", o), null, "no listed price, no guess");
});

test("the estimate is worst case at least as large as typical, and a model with no price cannot be planned", () => {
  const e = estimateRun({ provider: "anthropic", model: "claude-sonnet-5-5", maxSearches: 3, calls: 20 });
  assert.ok(e.worst >= e.typical && e.typical > 0);
  assert.ok(Math.abs(e.worst - 20 * e.worstPerCall) < 1e-9);
  assert.equal(estimateRun({ provider: "openai", model: "nope", maxSearches: 3, calls: 20 }), null);
  const cheap = estimateRun({ provider: "anthropic", model: "claude-haiku-5-5", maxSearches: 3, calls: 20 });
  assert.ok(cheap.worst < e.worst);
});

// ---------------------------------------------------------------------------
// Summary

test("Wilson intervals match the table in the measurement plan", () => {
  const a = wilson(2, 72);
  assert.ok(Math.abs(a.lo - 0.008) < 0.001 && Math.abs(a.hi - 0.096) < 0.001);
  const b = wilson(22, 72);
  assert.ok(Math.abs(b.lo - 0.211) < 0.001 && Math.abs(b.hi - 0.42) < 0.001);
  assert.deepEqual(wilson(0, 0), { lo: 0, hi: 0 });
});

test("the summary keeps providers, held out questions and poor fit apart, and drops invalid answers from the rate", () => {
  const mk = (provider, id, set, holdout, valid, mentioned, cited = []) => ({ provider, question_id: id, set, holdout, valid, mentioned: valid ? mentioned : null, cited_pages: cited });
  const rows = [
    mk("openai", "G01", "good-fit", "no", true, true, ["https://pasteandsave.com/"]),
    mk("openai", "G02", "good-fit", "no", true, false),
    mk("openai", "G03", "good-fit", "no", false, false),
    mk("openai", "G05", "good-fit", "yes", true, true),
    mk("openai", "P01", "poor-fit", "no", true, true),
    mk("openai", "B01", "branded", "no", true, true),
    mk("anthropic", "G01", "good-fit", "no", true, false),
  ];
  const s = summarise(rows);
  assert.equal(s.openai.attempts, 6);
  assert.equal(s.openai.invalid, 1);
  assert.deepEqual([s.openai.goodFitMentioned.k, s.openai.goodFitMentioned.n], [1, 2], "held out and invalid are not in the main rate");
  assert.deepEqual([s.openai.heldOutGoodFitMentioned.k, s.openai.heldOutGoodFitMentioned.n], [1, 1]);
  assert.deepEqual([s.openai.poorFitMentioned.k, s.openai.poorFitMentioned.n], [1, 1]);
  assert.equal(s.openai.goodFitCitedOwnPage.k, 1);
  assert.equal(s.openai.brandedAnswersToCheck, 1);
  assert.deepEqual([s.anthropic.goodFitMentioned.k, s.anthropic.goodFitMentioned.n], [0, 1]);
});

// ---------------------------------------------------------------------------
// The guards: none of these reach the network

function cli(argv, env = {}) {
  return spawnSync(process.execPath, ["ops/measure-ai-visibility.mjs", ...argv], {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
    // The keys are removed unless a test sets them, so a test can never use a real one.
    env: { ...process.env, OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "", ...env },
  });
}

test("by default the command only plans: it prints the cost, exits cleanly and sends nothing", () => {
  const r = cli([]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Question bank verified/);
  assert.match(r.stdout, /typical, \$\d+\.\d\d worst case/);
  assert.match(r.stdout, /Dry run\. Nothing was sent and no key was read/);
});

test("a real run needs --yes, and says it would spend money", () => {
  const r = cli(["--run"], { OPENAI_API_KEY: "sk-test-not-real", ANTHROPIC_API_KEY: "sk-ant-not-real" });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /would spend money/);
});

test("a real run without a key stops before any request", () => {
  const r = cli(["--run", "--yes"]);
  assert.equal(r.status, 3);
  assert.match(r.stderr, /No key in the environment/);
  assert.match(r.stderr, /Nothing was sent/);
});

test("a plan whose worst case is over the cap is refused even with a key and --yes", () => {
  const r = cli(["--run", "--yes", "--max-usd", "0.5"], { OPENAI_API_KEY: "sk-test-not-real", ANTHROPIC_API_KEY: "sk-ant-not-real" });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /over the cap/);
});

test("an unknown model or provider is refused, not guessed", () => {
  const m = cli(["--openai-model", "gpt-nope"]);
  assert.equal(m.status, 3);
  assert.match(m.stderr, /No listed price/);
  const p = cli(["--provider", "nobody"]);
  assert.equal(p.status, 3);
});

test("a probe is one question per provider and also needs --yes, and a summary of nothing says so", () => {
  const r = cli(["--probe"]);
  assert.equal(r.status, 3, "a probe spends money too");
  assert.match(r.stdout, /1 question \(probe: G01 only\)/);
  assert.match(r.stdout, /1 answers/);
  assert.match(r.stderr, /would spend money/);
  const s = cli(["--summary", "--days", "0"]);
  assert.equal(s.status, 0);
  assert.match(s.stdout, /Nothing has been measured yet/);
});

test("the only file that sends a request is the command, and only after the spending guards", () => {
  const lib = read("ops/lib/ai-visibility.mjs");
  assert.ok(!/\bfetch\(|process\.env|child_process|node:https?|node:net/.test(lib.replace(/^\s*(\/\/|\/\*|\*).*$/gm, "")), "the library neither sends nor reads keys");
  const cmd = read("ops/measure-ai-visibility.mjs");
  const code = cmd.replace(/^\s*\/\/.*$/gm, "");
  assert.equal(code.match(/\bfetch\(/g).length, 1, "one call site");
  assert.ok(code.indexOf("fetch(") > code.indexOf('die(3, "\\nThis would spend money'), "after the --yes check");
  assert.ok(code.indexOf("fetch(") > code.indexOf("over the cap"), "after the cap check");
  assert.ok(code.indexOf("fetch(") > code.indexOf("No key in the environment"), "after the key check");
  assert.ok(!/console\.(log|error)\([^)]*process\.env/.test(code), "a key is never printed");
});

test("saved results stay out of git", () => {
  assert.match(read(".gitignore"), /^\/data$/m);
});
