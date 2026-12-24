#!/usr/bin/env node
// Weekly AI visibility measurement: asks the frozen question bank to an
// assistant API with web search switched on, scores the answers, and keeps the
// results. It COSTS MONEY when it runs for real.
//
//   node ops/measure-ai-visibility.mjs                  plan and cost only. No network. The default.
//   node ops/measure-ai-visibility.mjs --probe --yes    one question per provider, to measure real cost
//   node ops/measure-ai-visibility.mjs --run --yes      the full bank, once per provider
//   node ops/measure-ai-visibility.mjs --summary        read the saved results. No network.
//
// A live run needs --yes, a key in the environment (OPENAI_API_KEY and or
// ANTHROPIC_API_KEY), and a plan whose worst case stays under --max-usd
// (default 4). Keys are read from the environment only and never printed.
// Nothing schedules itself: install a timer only after reading the cost.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ASSUMED_TOKENS,
  DEFAULTS,
  PRICES,
  PRICES_CHECKED,
  anthropicRequest,
  costOfAnswer,
  estimateRun,
  openaiRequest,
  parseAnthropic,
  parseCsv,
  parseOpenAI,
  scoreAnswer,
  summarise,
  verifyBank,
} from "./lib/ai-visibility.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BANK = path.join(root, "docs/ai-visibility/question-bank.csv");
const BANK_HASH = path.join(root, "docs/ai-visibility/question-bank.sha256");
const OUT_DIR = path.join(root, "data/ai-visibility");

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : d;
};

const providerArg = opt("provider", "both");
const providers = providerArg === "both" ? ["openai", "anthropic"] : [providerArg];
if (!providers.every((p) => p === "openai" || p === "anthropic")) {
  console.error('--provider must be openai, anthropic or both.');
  process.exit(3);
}
const models = { openai: opt("openai-model", DEFAULTS.openai.model), anthropic: opt("anthropic-model", DEFAULTS.anthropic.model) };
const maxSearches = Math.max(1, Math.min(5, Number(opt("max-searches", 3)) || 3));
const maxUsd = Number(opt("max-usd", 4));
const KEY_ENV = { openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY" };

function die(code, message) {
  console.error(message);
  process.exit(code);
}

// ---------------------------------------------------------------------------
// Summary of saved results: no bank, no network

function readSaved(days) {
  if (!fs.existsSync(OUT_DIR)) return [];
  const since = Date.now() - days * 86_400_000;
  const rows = [];
  for (const f of fs.readdirSync(OUT_DIR).filter((x) => /^\d{4}-\d{2}-\d{2}.*\.jsonl$/.test(x))) {
    for (const line of fs.readFileSync(path.join(OUT_DIR, f), "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line);
        if (Date.parse(r.date) >= since) rows.push(r);
      } catch {
        // a torn line is skipped
      }
    }
  }
  return rows;
}

const pct = (x) => (x === null ? "n/a" : `${Math.round(x * 100)}%`);

function printSummary(rows) {
  if (rows.length === 0) {
    console.log("No saved results in that window. Nothing has been measured yet.");
    return;
  }
  const s = summarise(rows);
  const spent = rows.reduce((t, r) => t + (r.cost_usd ?? 0), 0);
  console.log(`Attempts: ${rows.length}. Spent: about $${spent.toFixed(2)}. These are API answers with web search on, a stand in for the apps.\n`);
  for (const [p, v] of Object.entries(s)) {
    console.log(`${p}`);
    console.log(`  attempts ${v.attempts}, not valid ${v.invalid} (${pct(v.invalidShare)})`);
    const g = v.goodFitMentioned;
    console.log(`  good fit questions that name the site: ${g.k} of ${g.n} (${pct(g.share)}, 95% interval ${pct(g.lo)} to ${pct(g.hi)}). A mention is not always a recommendation: read the review list.`);
    console.log(`  of those, answers citing a pasteandsave.com page: ${v.goodFitCitedOwnPage.k} of ${v.goodFitCitedOwnPage.n}`);
    console.log(`  held out good fit (read only at the end of a campaign): ${v.heldOutGoodFitMentioned.k} of ${v.heldOutGoodFitMentioned.n}`);
    console.log(`  poor fit questions that name the site: ${v.poorFitMentioned.k} of ${v.poorFitMentioned.n} (target 0, each one needs reading)`);
    console.log(`  branded answers waiting for a fact check: ${v.brandedAnswersToCheck}\n`);
  }
  const review = rows.filter((r) => r.needs_review);
  console.log(`Answers for a person to read: ${review.length}`);
  for (const r of review.slice(0, 40)) console.log(`  ${r.date.slice(0, 10)} ${r.provider} ${r.question_id}: ${r.review_reason}`);
}

if (flag("summary")) {
  printSummary(readSaved(Number(opt("days", 28))));
  process.exit(0);
}

// ---------------------------------------------------------------------------
// The plan

const bankBytes = fs.readFileSync(BANK);
const check = verifyBank(bankBytes, fs.readFileSync(BANK_HASH, "utf8"));
if (!check.ok) {
  die(2, `The question bank has changed.\n  recorded ${check.expected}\n  actual   ${check.actual}\nA changed bank is a new bank. Do not mix it into this series.`);
}
let bank = parseCsv(bankBytes.toString("utf8"));
const sets = opt("sets", "good-fit,branded,poor-fit").split(",");
bank = bank.filter((r) => sets.includes(r.set));
const probe = flag("probe");
if (probe) bank = bank.filter((r) => r.id === "G01");

const plan = providers.map((p) => ({ provider: p, ...estimateRun({ provider: p, model: models[p], maxSearches, calls: bank.length }) }));
const unknown = providers.filter((p, i) => !plan[i].model);
if (unknown.length) {
  die(3, `No listed price for the model chosen for ${unknown.join(", ")}. Known models: ${providers.map((p) => `${p}: ${Object.keys(PRICES[p].models).join(", ")}`).join("; ")}.`);
}
const worst = plan.reduce((t, p) => t + p.worst, 0);
const typical = plan.reduce((t, p) => t + p.typical, 0);

console.log(`Question bank verified (${check.actual.slice(0, 12)}...). ${bank.length} question${bank.length === 1 ? "" : "s"}${probe ? " (probe: G01 only)" : ""}, ${providers.length} provider${providers.length === 1 ? "" : "s"}.`);
console.log(`Prices read from the providers' pages on ${PRICES_CHECKED}. Token counts are assumed (${ASSUMED_TOKENS.in} in, ${ASSUMED_TOKENS.out} out per answer) until a probe measures them.\n`);
for (const p of plan) {
  console.log(`${p.provider} ${p.model}: ${p.calls} answers, up to ${maxSearches} searches each. About $${p.typical.toFixed(2)} typical, $${p.worst.toFixed(2)} worst case.`);
}
console.log(`\nThis run: about $${typical.toFixed(2)} typical, $${worst.toFixed(2)} worst case. Cap: $${maxUsd.toFixed(2)}.`);
if (!probe) console.log(`Weekly: about $${(typical * 4.33).toFixed(0)} to $${(worst * 4.33).toFixed(0)} a month.`);

const live = flag("run") || probe;
if (!live) {
  console.log("\nDry run. Nothing was sent and no key was read. Add --probe --yes to measure the real cost of one question.");
  process.exit(0);
}
if (!flag("yes")) die(3, "\nThis would spend money. Add --yes to confirm.");
if (worst > maxUsd) die(3, `\nThe worst case ($${worst.toFixed(2)}) is over the cap ($${maxUsd.toFixed(2)}). Raise --max-usd, use fewer questions, or pick a cheaper model.`);
const missing = providers.filter((p) => !process.env[KEY_ENV[p]]);
if (missing.length) die(3, `\nNo key in the environment for ${missing.join(", ")} (${missing.map((p) => KEY_ENV[p]).join(", ")}). Nothing was sent.`);

// ---------------------------------------------------------------------------
// Live

async function ask(provider, question) {
  const req = provider === "openai" ? openaiRequest(question, { model: models.openai, maxSearches }) : anthropicRequest(question, { model: models.anthropic, maxSearches });
  const headers =
    provider === "openai"
      ? { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }
      : { "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" };
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(req.url, { method: "POST", headers, body: JSON.stringify(req.body), signal: AbortSignal.timeout(180_000) });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // not JSON
    }
    // A throttled or overloaded call is not billed, so one retry cannot double the cost.
    if ((res.status === 429 || res.status >= 500) && attempt === 0) {
      await new Promise((r) => setTimeout(r, 8000));
      continue;
    }
    if (!res.ok) return { error: `HTTP ${res.status}: ${String(json?.error?.message ?? text).slice(0, 160)}`.replace(/(sk-|key-)[A-Za-z0-9_-]+/g, "[key]") };
    return { parsed: provider === "openai" ? parseOpenAI(json) : parseAnthropic(json) };
  }
  return { error: "gave up after one retry" };
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const stamp = new Date().toISOString();
const file = path.join(OUT_DIR, `${stamp.slice(0, 10)}${probe ? "-probe" : ""}.jsonl`);
let spent = 0;
const rows = [];
let stopped = false;

outer: for (const provider of providers) {
  const worstPerCall = plan.find((p) => p.provider === provider).worstPerCall;
  for (const q of bank) {
    if (spent + worstPerCall > maxUsd) {
      console.error(`Stopping: the next answer could take spending past the $${maxUsd.toFixed(2)} cap (spent about $${spent.toFixed(2)}).`);
      stopped = true;
      break outer;
    }
    const r = await ask(provider, q.question);
    const answer = r.parsed ?? { text: "", searches: 0, queries: [], cited: [], usage: { in: 0, out: 0 }, error: r.error, incomplete: false };
    const cost = r.parsed ? (costOfAnswer(provider, models[provider], answer) ?? 0) : 0;
    spent += cost;
    const row = {
      date: stamp,
      provider,
      model: models[provider],
      ...scoreAnswer(q, answer),
      queries: answer.queries,
      usage: answer.usage,
      cost_usd: Number(cost.toFixed(5)),
      answer: answer.text.slice(0, 6000),
      cited: answer.cited.slice(0, 30).map((c) => c.url),
    };
    rows.push(row);
    fs.appendFileSync(file, JSON.stringify(row) + "\n");
    console.log(`${provider} ${q.id}: ${row.valid ? (row.mentioned ? "names the site" : "does not name it") : `not valid (${row.invalid_reason})`}, ${answer.searches} searches, ${answer.usage.in} in / ${answer.usage.out} out, $${cost.toFixed(4)}`);
    // A failed probe means the model or the tool is not available: do not go on to the next provider's bank.
    if (probe && row.invalid_reason.startsWith("HTTP")) break;
  }
}

console.log(`\nSpent about $${spent.toFixed(2)}${stopped ? " (stopped at the cap)" : ""}. Saved to ${path.relative(root, file)}.`);
if (probe && rows.length) {
  const real = rows.map((r) => `${r.provider}: ${r.usage.in} in, ${r.usage.out} out, ${r.searches} searches = $${r.cost_usd}`).join("; ");
  console.log(`Measured for one question: ${real}. Multiply by 20 for a full bank.`);
}
printSummary(rows);
