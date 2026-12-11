// Which AI products may be handed the Markdown view when a request states no
// preference, and how a request is proven to come from one of them.
//
// A user agent string is a claim anyone can type, so a name alone never earns
// the agent view. Each product here is checked against the address list its
// own maker publishes (first party JSON, fetched from the maker's own site).
// A request that names a product but comes from an address not on that list,
// or from a list not loaded yet, is treated as an ordinary visitor and gets
// the HTML page. That is the safe failure: nobody loses the normal page.
//
// Only user requested fetchers are routed this way (a person asked the
// assistant to read this page). Search indexers and training crawlers keep the
// HTML page they expect, as every other crawler does.
//
// No imports on purpose: the tests load this file directly.

export type AgentRole = "user-fetch" | "search-index" | "training";

export type AgentRule = {
  id: string;
  vendor: string;
  /** The product token in the user agent string. */
  token: string;
  role: AgentRole;
  /** The vendor's own published address list, when there is one. */
  list?: string;
  /** Whether this product is handed Markdown when it states no preference. */
  autoMarkdown: boolean;
  /** Where this is documented, and the date it was checked. */
  source: string;
};

export const CHECKED_ON = "2026-12-11";

export const AGENTS: AgentRule[] = [
  {
    id: "chatgpt-user",
    vendor: "OpenAI",
    token: "ChatGPT-User",
    role: "user-fetch",
    list: "https://openai.com/chatgpt-user.json",
    autoMarkdown: true,
    source: "https://developers.openai.com/api/docs/bots",
  },
  {
    id: "oai-searchbot",
    vendor: "OpenAI",
    token: "OAI-SearchBot",
    role: "search-index",
    list: "https://openai.com/searchbot.json",
    autoMarkdown: false,
    source: "https://developers.openai.com/api/docs/bots",
  },
  {
    id: "gptbot",
    vendor: "OpenAI",
    token: "GPTBot",
    role: "training",
    list: "https://openai.com/gptbot.json",
    autoMarkdown: false,
    source: "https://developers.openai.com/api/docs/bots",
  },
  {
    id: "perplexity-user",
    vendor: "Perplexity",
    token: "Perplexity-User",
    role: "user-fetch",
    list: "https://www.perplexity.ai/perplexity-user.json",
    autoMarkdown: true,
    source: "https://docs.perplexity.ai/guides/bots",
  },
  {
    id: "perplexitybot",
    vendor: "Perplexity",
    token: "PerplexityBot",
    role: "search-index",
    list: "https://www.perplexity.ai/perplexitybot.json",
    autoMarkdown: false,
    source: "https://docs.perplexity.ai/guides/bots",
  },
  {
    // Anthropic documents the three robots but publishes no address list, so a
    // request cannot be proven to be theirs. It gets the HTML page and the
    // alternate link, which it can follow.
    id: "claude-user",
    vendor: "Anthropic",
    token: "Claude-User",
    role: "user-fetch",
    autoMarkdown: false,
    source: "https://privacy.claude.com/en/articles/8896518",
  },
];

/** The rule whose token appears in a user agent string, or null. */
export function classifyAgent(userAgent: string | null | undefined): AgentRule | null {
  if (!userAgent) return null;
  const ua = userAgent.toLowerCase();
  return AGENTS.find((a) => ua.includes(a.token.toLowerCase())) ?? null;
}

// ---------------------------------------------------------------------------
// Address matching

function parseV4(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

function parseV6(ip: string): bigint | null {
  let text = ip.toLowerCase();
  // ::ffff:1.2.3.4 carries an IPv4 address in its last 32 bits.
  const tail = /:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (tail) {
    const v4 = parseV4(tail[1]);
    if (v4 === null) return null;
    text = text.slice(0, tail.index) + ":" + ((v4 >>> 16) & 0xffff).toString(16) + ":" + (v4 & 0xffff).toString(16);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  if (groups.length !== 8) return null;
  let n = BigInt(0);
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    n = (n << BigInt(16)) | BigInt(parseInt(g, 16));
  }
  return n;
}

/** Whether an address (IPv4 or IPv6) falls inside a CIDR block such as 104.210.140.128/28. */
export function ipInCidr(ip: string, cidr: string): boolean {
  const [base, bitsText] = cidr.split("/");
  const bits = Number(bitsText);
  if (!base || !Number.isInteger(bits)) return false;
  const v4 = parseV4(ip);
  const baseV4 = parseV4(base);
  if (v4 !== null && baseV4 !== null) {
    if (bits < 0 || bits > 32) return false;
    if (bits === 0) return true;
    const shift = 32 - bits;
    return Math.floor(v4 / 2 ** shift) === Math.floor(baseV4 / 2 ** shift);
  }
  const v6 = parseV6(ip);
  const baseV6 = parseV6(base);
  if (v6 !== null && baseV6 !== null) {
    if (bits < 0 || bits > 128) return false;
    if (bits === 0) return true;
    const shift = BigInt(128 - bits);
    return v6 >> shift === baseV6 >> shift;
  }
  return false;
}

// ---------------------------------------------------------------------------
// The published lists, fetched from each maker and kept in memory

type Cached = { at: number; prefixes: string[] };

const lists = new Map<string, Cached>();
const loading = new Set<string>();
const FRESH_MS = 6 * 60 * 60 * 1000;
/** A list that could not be refreshed is trusted for this long, then dropped. */
const STALE_LIMIT_MS = 7 * 24 * 60 * 60 * 1000;

type PrefixList = { prefixes?: { ipv4Prefix?: string; ipv6Prefix?: string }[] };

export function parsePrefixList(json: unknown): string[] {
  const list = (json as PrefixList | null)?.prefixes;
  if (!Array.isArray(list)) return [];
  return list.flatMap((p) => [p?.ipv4Prefix, p?.ipv6Prefix].filter((x): x is string => typeof x === "string"));
}

async function refresh(rule: AgentRule): Promise<void> {
  if (!rule.list || loading.has(rule.id)) return;
  loading.add(rule.id);
  try {
    const res = await fetch(rule.list, { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
    if (!res.ok) return;
    const prefixes = parsePrefixList(await res.json());
    if (prefixes.length > 0) lists.set(rule.id, { at: Date.now(), prefixes });
  } catch {
    // Keep what we had. An unreachable list never turns into "allow".
  } finally {
    loading.delete(rule.id);
  }
}

/** Loads every list that an automatic rule depends on. Safe to call repeatedly. */
export function warmAgentLists(): Promise<void[]> {
  return Promise.all(AGENTS.filter((a) => a.autoMarkdown && a.list).map(refresh));
}

/**
 * True when the user agent names a product that is routed automatically AND
 * the address is in that maker's published list. Never waits on the network:
 * a list that is missing or too old answers false (and is refreshed in the
 * background), so the visitor gets the ordinary page.
 */
export function isVerifiedAutoAgent(userAgent: string | null | undefined, ip: string | null | undefined): AgentRule | null {
  const rule = classifyAgent(userAgent);
  if (!rule || !rule.autoMarkdown || !rule.list || !ip) return null;
  const cached = lists.get(rule.id);
  const now = Date.now();
  if (!cached || now - cached.at > FRESH_MS) void refresh(rule);
  if (!cached || now - cached.at > STALE_LIMIT_MS) return null;
  return cached.prefixes.some((p) => ipInCidr(ip, p)) ? rule : null;
}

/** For tests: put a list in place without the network. */
export function setListForTest(id: string, prefixes: string[], at = Date.now()): void {
  lists.set(id, { at, prefixes });
}

export function clearListsForTest(): void {
  lists.clear();
}
