// Content negotiation for the pages that have an agent view: which of the two
// representations (HTML or Markdown) an Accept header asks for.
//
// RFC 9110 section 12.5.1 is the rulebook. Each media range carries a weight
// (q, default 1), and where several ranges match a type the most specific one
// decides: text/html beats text/*, which beats */*. That is why
// "text/markdown;q=0, */*;q=1" means "anything except Markdown", and why a
// browser's long list ending in */*;q=0.8 still prefers HTML to Markdown.
//
// No imports on purpose: the tests load this file directly.

export type Representation = "html" | "markdown";

export type Choice =
  /** One of the two is asked for more strongly than the other. */
  | { kind: Representation; decisive: true }
  // Both are equally acceptable (no header, a bare wildcard, or equal weights): the server picks.
  | { kind: "html"; decisive: false }
  /** The header lists ranges and neither type is acceptable: 406. */
  | { kind: "none"; decisive: true };

type Range = { type: string; subtype: string; q: number };

/**
 * The ranges of an Accept header. Unparseable pieces are dropped, so a header
 * that is entirely garbage reads as "no header" and gets the default page,
 * which is what RFC 9110 allows ("disregard the header field").
 */
export function parseAccept(header: string | null | undefined): Range[] {
  if (!header) return [];
  const ranges: Range[] = [];
  for (const part of header.split(",")) {
    const [rawType, ...params] = part.split(";").map((s) => s.trim());
    const match = /^([a-z0-9!#$&^_.+*-]+)\/([a-z0-9!#$&^_.+*-]+)$/i.exec(rawType ?? "");
    if (!match) continue;
    let q = 1;
    let valid = true;
    for (const p of params) {
      const m = /^q\s*=\s*(.*)$/i.exec(p);
      if (m) {
        // The grammar allows 0 to 1 with at most three decimals. Anything
        // else is a malformed range and is dropped rather than guessed at.
        if (/^(0(\.\d{0,3})?|1(\.0{0,3})?)$/.test(m[1])) q = Number(m[1]);
        else valid = false;
        // Anything after q is an accept extension, not a media type parameter.
        break;
      }
    }
    if (valid) ranges.push({ type: match[1].toLowerCase(), subtype: match[2].toLowerCase(), q });
  }
  return ranges;
}

/** The weight a header gives a media type: its most specific matching range, or 0 when none matches. */
export function weightOf(ranges: Range[], mediaType: string): number {
  const [type, subtype] = mediaType.toLowerCase().split("/");
  let best = -1;
  let specificity = -1;
  for (const r of ranges) {
    let s = -1;
    if (r.type === type && r.subtype === subtype) s = 2;
    else if (r.type === type && r.subtype === "*") s = 1;
    else if (r.type === "*" && r.subtype === "*") s = 0;
    if (s > specificity) {
      specificity = s;
      best = r.q;
    }
  }
  return best < 0 ? 0 : best;
}

export function negotiate(acceptHeader: string | null | undefined): Choice {
  const ranges = parseAccept(acceptHeader);
  // No header, or nothing in it that parses: no preference.
  if (ranges.length === 0) return { kind: "html", decisive: false };

  const html = weightOf(ranges, "text/html");
  const markdown = weightOf(ranges, "text/markdown");

  if (html === 0 && markdown === 0) return { kind: "none", decisive: true };
  if (markdown > html) return { kind: "markdown", decisive: true };
  if (html > markdown) return { kind: "html", decisive: true };
  return { kind: "html", decisive: false };
}

/**
 * The address of a page's agent view: /agent for the home page, /agent/blog/x
 * for /blog/x, /agent/es/tiktok-video-downloader for a translated page. The
 * input is the page's own address, language prefix included.
 */
export function agentPath(pagePath: string): string {
  return pagePath === "/" ? "/agent" : `/agent${pagePath}`;
}

/** The page an /agent address describes, or null when the address is not an agent address. */
export function pageOfAgentPath(pathname: string): string | null {
  if (pathname === "/agent" || pathname === "/agent/") return "/";
  if (!pathname.startsWith("/agent/")) return null;
  const rest = pathname.slice("/agent".length).replace(/\/+$/, "");
  return rest === "" ? "/" : rest;
}

/** Appends a token to a Vary header value without repeating one already there. */
export function mergeVary(existing: string | null | undefined, token: string): string {
  const have = (existing ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (have.includes("*")) return "*";
  if (!have.some((h) => h.toLowerCase() === token.toLowerCase())) have.push(token);
  return have.join(", ");
}
