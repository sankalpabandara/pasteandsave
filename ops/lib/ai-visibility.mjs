// The parts of the weekly AI visibility measurement that need no network:
// reading the frozen question bank, building each provider's request, reading
// each provider's answer, scoring it, and working out what it costs.
//
// Nothing here makes a request or reads a key. The command line wrapper
// (ops/measure-ai-visibility.mjs) is the only file that does either.
//
// Both providers are an API with its web search tool switched on. That is a
// stand in for the consumer apps, not the same thing: ChatGPT and Claude add
// their own instructions, memory, models and ranking. A series from this file
// is therefore kept apart from any hand run wave on the real apps.

import crypto from "node:crypto";

export const PRICES_CHECKED = "2026-12-11";

/**
 * List prices in US dollars, read from the providers' own pricing pages on
 * PRICES_CHECKED. Tokens are dollars per million. Search is dollars per
 * thousand calls. A model that is not in this table cannot be run, because its
 * cost would be a guess.
 */
export const PRICES = {
  openai: {
    source: "https://developers.openai.com/api/docs/pricing",
    searchPerThousand: 10,
    models: {
      "gpt-6.2-sol": { in: 2, out: 10 },
      "gpt-6.2-astra": { in: 8, out: 40 },
      "gpt-6.1-terra": { in: 0.5, out: 2.5 },
      "gpt-6-luna": { in: 0.05, out: 0.25 },
    },
  },
  anthropic: {
    source: "https://docs.claude.com/en/docs/about-claude/pricing",
    searchPerThousand: 10,
    models: {
      "claude-sonnet-5-5": { in: 2, out: 10 },
      "claude-haiku-5-5": { in: 0.1, out: 0.5, note: "rate for prompts up to 100,000 tokens" },
      "claude-opus-5-5": { in: 4, out: 20 },
    },
  },
};

export const DEFAULTS = {
  openai: { model: "gpt-6.2-sol", maxSearches: 3 },
  anthropic: { model: "claude-sonnet-5-5", maxSearches: 3 },
};

/**
 * Planning figures for one answer, until a real run has measured them. The
 * Anthropic documentation's own example used 6,039 input and 931 output tokens
 * for one search. Several searches and a longer answer are assumed here, and
 * the first probe replaces this guess with a measured number.
 */
export const ASSUMED_TOKENS = { in: 20_000, out: 1_500 };
/** Output cap sent with every request, so one answer cannot run away. */
export const MAX_OUTPUT_TOKENS = 1_800;

// ---------------------------------------------------------------------------
// The bank

/** Parses the bank's CSV (quoted fields, no embedded quotes or line breaks). */
export function parseCsv(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim() !== "");
  const split = (line) => [...line.matchAll(/"((?:[^"]|"")*)"|([^,]+)|(?<=,)(?=,)|(?<=,)$/g)].map((m) => (m[1] ?? m[2] ?? "").replace(/""/g, '"'));
  const header = split(lines[0]);
  return lines.slice(1).map((line) => {
    const cells = split(line);
    return Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ""]));
  });
}

export function sha256(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

/**
 * Checks the bank against its recorded hash. A changed bank is a new bank and
 * must not be mixed into an old series, so a mismatch stops the run.
 */
export function verifyBank(csvBytes, recorded) {
  const expected = String(recorded).trim().split(/\s+/)[0].toLowerCase();
  const actual = sha256(csvBytes);
  return { ok: actual === expected, expected, actual };
}

// ---------------------------------------------------------------------------
// Requests

export function openaiRequest(question, { model = DEFAULTS.openai.model, maxSearches = DEFAULTS.openai.maxSearches } = {}) {
  return {
    url: "https://api.openai.com/v1/responses",
    body: {
      model,
      input: question,
      tools: [{ type: "web_search" }],
      max_tool_calls: maxSearches,
      max_output_tokens: MAX_OUTPUT_TOKENS,
      store: false,
    },
  };
}

export function anthropicRequest(question, { model = DEFAULTS.anthropic.model, maxSearches = DEFAULTS.anthropic.maxSearches } = {}) {
  return {
    url: "https://api.anthropic.com/v1/messages",
    body: {
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      messages: [{ role: "user", content: question }],
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: maxSearches }],
    },
  };
}

// ---------------------------------------------------------------------------
// Answers

/**
 * What every provider's answer is reduced to.
 * searches: how many searches the provider says it ran (0 means the answer
 * came from memory, so the attempt is not valid).
 */
function emptyAnswer() {
  return { text: "", searches: 0, queries: [], cited: [], usage: { in: 0, out: 0 }, error: null, incomplete: false };
}

export function parseOpenAI(json) {
  const a = emptyAnswer();
  if (!json || typeof json !== "object") return { ...a, error: "no answer" };
  if (json.error) return { ...a, error: String(json.error.message ?? json.error.code ?? "error").slice(0, 200) };
  for (const item of Array.isArray(json.output) ? json.output : []) {
    if (item.type === "web_search_call") {
      // Only a search action costs a call. Opening or finding in a page does not.
      if (!item.action || item.action.type === "search") a.searches++;
      if (item.action?.query) a.queries.push(String(item.action.query));
    } else if (item.type === "message") {
      for (const c of Array.isArray(item.content) ? item.content : []) {
        if (c.type !== "output_text") continue;
        a.text += (a.text ? "\n" : "") + String(c.text ?? "");
        for (const n of Array.isArray(c.annotations) ? c.annotations : []) {
          if (n.type === "url_citation" && n.url) a.cited.push({ url: String(n.url), title: String(n.title ?? "") });
        }
      }
    }
  }
  a.usage = { in: Number(json.usage?.input_tokens) || 0, out: Number(json.usage?.output_tokens) || 0 };
  a.incomplete = json.status === "incomplete";
  return a;
}

export function parseAnthropic(json) {
  const a = emptyAnswer();
  if (!json || typeof json !== "object") return { ...a, error: "no answer" };
  if (json.type === "error" || json.error) return { ...a, error: String(json.error?.message ?? "error").slice(0, 200) };
  for (const block of Array.isArray(json.content) ? json.content : []) {
    if (block.type === "text") {
      a.text += String(block.text ?? "");
      for (const c of Array.isArray(block.citations) ? block.citations : []) {
        if (c.url) a.cited.push({ url: String(c.url), title: String(c.title ?? "") });
      }
    } else if (block.type === "server_tool_use" && block.name === "web_search") {
      if (block.input?.query) a.queries.push(String(block.input.query));
    } else if (block.type === "web_search_tool_result" && !Array.isArray(block.content) && block.content?.error_code) {
      a.error = `search error: ${block.content.error_code}`;
    }
  }
  a.searches = Number(json.usage?.server_tool_use?.web_search_requests) || a.queries.length;
  a.usage = { in: Number(json.usage?.input_tokens) || 0, out: Number(json.usage?.output_tokens) || 0 };
  // The turn stopped part way and could be continued. The run does not continue it,
  // so the answer is marked, not scored as if it were finished.
  a.incomplete = json.stop_reason === "pause_turn" || json.stop_reason === "max_tokens";
  return a;
}

// ---------------------------------------------------------------------------
// Scoring

const NAME = /paste\s?and\s?save/i;
const OWN_HOST = /(^|\.)pasteandsave\.com$/i;

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Scores one answer against one bank row. What is automated is only what can
 * be decided from the text:
 *
 * - mentioned: the site is named. A mention is NOT the same as a
 *   recommendation, so for the good fit set this is an upper bound, and any
 *   answer that mentions the site is also listed for a person to read.
 * - first_mention: where in the answer it first appears (0 is the start, 1 the end).
 * - cited_pages: pasteandsave.com pages the answer links or cites.
 * - the branded set has no automatic score at all: fact checks need a person.
 */
export function scoreAnswer(row, answer) {
  const text = answer.text || "";
  const m = NAME.exec(text);
  const cited = [...new Set(answer.cited.map((c) => c.url).filter((u) => OWN_HOST.test(hostOf(u))))];
  // A bare address in the text counts as a mention of the site too.
  const bareUrls = [...text.matchAll(/https?:\/\/[^\s)\]]+/g)].map((x) => x[0]).filter((u) => OWN_HOST.test(hostOf(u)));
  const mentioned = Boolean(m) || cited.length > 0 || bareUrls.length > 0;
  const valid = !answer.error && !answer.incomplete && answer.searches > 0 && text.trim().length > 0;
  let reason = "";
  if (answer.error) reason = answer.error;
  else if (answer.incomplete) reason = "answer was cut short";
  else if (answer.searches === 0) reason = "did not search";
  else if (!text.trim()) reason = "empty answer";
  return {
    question_id: row.id,
    set: row.set,
    holdout: row.holdout,
    valid,
    invalid_reason: valid ? "" : reason,
    mentioned: valid ? mentioned : null,
    first_mention: valid && m ? Number((m.index / Math.max(1, text.length)).toFixed(2)) : null,
    cited_pages: valid ? cited : [],
    cited_count: valid ? answer.cited.length : 0,
    searches: answer.searches,
    needs_review: valid && (row.set === "branded" || (row.set !== "good-fit" && mentioned) || (row.set === "good-fit" && mentioned)),
    review_reason: !valid
      ? ""
      : row.set === "branded"
        ? "check each fact against the record"
        : row.set === "poor-fit" && mentioned
          ? "mentioned on a poor fit question: is it recommended, or warned against"
          : row.set === "good-fit" && mentioned
            ? "mentioned: is it recommended, or named as a bad example"
            : "",
  };
}

// ---------------------------------------------------------------------------
// Cost

/** Dollars for one answer from what the provider reported, or null if the model has no listed price. */
export function costOfAnswer(provider, model, answer) {
  const p = PRICES[provider];
  const m = p?.models[model];
  if (!m) return null;
  return (answer.usage.in * m.in + answer.usage.out * m.out) / 1e6 + (answer.searches * p.searchPerThousand) / 1000;
}

/**
 * The cost of a planned run before it starts. "worst" assumes every answer
 * uses every allowed search and the assumed token counts; "typical" assumes
 * 2 searches. Both are planning numbers, not measurements.
 */
export function estimateRun({ provider, model, maxSearches, calls, tokens = ASSUMED_TOKENS }) {
  const p = PRICES[provider];
  const m = p?.models[model];
  if (!m) return null;
  const perCall = (searches) => (tokens.in * m.in + tokens.out * m.out) / 1e6 + (searches * p.searchPerThousand) / 1000;
  const typicalSearches = Math.min(2, maxSearches);
  return {
    provider,
    model,
    calls,
    worstPerCall: perCall(maxSearches),
    typicalPerCall: perCall(typicalSearches),
    worst: calls * perCall(maxSearches),
    typical: calls * perCall(typicalSearches),
  };
}

// ---------------------------------------------------------------------------
// Summary

/** 95 percent Wilson interval for k of n, as fractions. */
export function wilson(k, n, z = 1.959964) {
  if (n === 0) return { lo: 0, hi: 0 };
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const r = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { lo: (c - r) / d, hi: (c + r) / d };
}

/**
 * Rolls scored attempts into the numbers the plan asks for, per provider.
 * Held out questions are counted apart and never added to the main rate.
 */
export function summarise(rows) {
  const out = {};
  for (const provider of [...new Set(rows.map((r) => r.provider))]) {
    const mine = rows.filter((r) => r.provider === provider);
    const valid = mine.filter((r) => r.valid);
    const part = (set, holdout) => valid.filter((r) => r.set === set && (r.holdout === "yes") === holdout);
    const rate = (list) => {
      const k = list.filter((r) => r.mentioned).length;
      return { k, n: list.length, share: list.length ? k / list.length : null, ...wilson(k, list.length) };
    };
    const good = part("good-fit", false);
    out[provider] = {
      attempts: mine.length,
      invalid: mine.length - valid.length,
      invalidShare: mine.length ? (mine.length - valid.length) / mine.length : null,
      goodFitMentioned: rate(good),
      goodFitCitedOwnPage: (() => {
        const k = good.filter((r) => r.cited_pages.length > 0).length;
        return { k, n: good.length, share: good.length ? k / good.length : null };
      })(),
      heldOutGoodFitMentioned: rate(part("good-fit", true)),
      poorFitMentioned: rate([...part("poor-fit", false), ...part("poor-fit", true)]),
      brandedAnswersToCheck: valid.filter((r) => r.set === "branded").length,
    };
  }
  return out;
}
