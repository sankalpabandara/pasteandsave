import { createHash } from "node:crypto";
import { mergeVary } from "@/lib/negotiate";
import { agentDocFor, statusDoc, type AgentDoc } from "@/lib/agent-view";
import { getHealth, readStatusLog } from "@/lib/status-store";

// The agent view of a page: /agent for the home page, /agent/blog/x for
// /blog/x, /agent/es/tiktok-video-downloader for a translated page.
//
// It is reached two ways. Anyone can open the address, a person included, and
// it always answers with Markdown. And a request for a page's own address that
// asks for Markdown (or comes from a verified agent that states no preference)
// is rewritten here by next.config.ts after proxy.ts has decided; proxy.ts
// marks those requests with x-agent-view: negotiated (the Accept header chose
// it) or verified (the sender is a verified agent that stated no preference),
// so the answer can say Vary: Accept and the two representations are never
// mixed up by a cache. The verified kind is also never cacheable.

export const dynamic = "force-dynamic";

const TYPE = "text/markdown; charset=utf-8";

async function docFor(path: string): Promise<AgentDoc | null> {
  if (path === "/status") {
    const [report, log] = await Promise.all([getHealth(), readStatusLog()]);
    return statusDoc(report, log.changes);
  }
  return agentDocFor(path);
}

async function respond(request: Request, path: string, withBody: boolean): Promise<Response> {
  const doc = await docFor(path);
  const mode = request.headers.get("x-agent-view");
  const negotiated = mode === "negotiated" || mode === "verified";
  if (!doc) {
    return new Response("There is no agent view of this page.\n", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const body = doc.markdown.endsWith("\n") ? doc.markdown : `${doc.markdown}\n`;
  // The validator belongs to these exact bytes. It is prefixed so it can never
  // equal one an HTML response might carry for the same address.
  const etag = `"md-${createHash("sha256").update(body).digest("hex").slice(0, 24)}"`;

  const headers = new Headers({
    "Content-Type": TYPE,
    "Content-Language": doc.locale,
    ETag: etag,
    // Revalidate every time: the edit that matters (a price, a limit, a
    // withdrawn page) must reach the reader, and the ETag keeps it cheap.
    "Cache-Control": "no-cache",
  });
  if (doc.canonicalUrl) headers.set("Link", `<${doc.canonicalUrl}>; rel="canonical"`);
  if (negotiated) headers.set("Vary", mergeVary(headers.get("Vary"), "Accept"));
  if (mode === "verified") {
    // Chosen from the User-Agent and the address, which a cache cannot see.
    headers.set("Vary", mergeVary(headers.get("Vary"), "User-Agent"));
    headers.set("Cache-Control", "private, no-store");
  }

  const match = request.headers.get("if-none-match");
  if (match && match.split(",").some((t) => t.trim() === etag || t.trim() === `W/${etag}`)) {
    return new Response(null, { status: 304, headers });
  }
  // A HEAD request reports the length the GET would have.
  headers.set("Content-Length", String(Buffer.byteLength(body)));
  return new Response(withBody ? body : null, { status: 200, headers });
}

function pathOf(params: { path?: string[] }): string {
  const parts = params.path ?? [];
  return parts.length === 0 ? "/" : `/${parts.join("/")}`;
}

export async function GET(request: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  return respond(request, pathOf(await ctx.params), true);
}

export async function HEAD(request: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  return respond(request, pathOf(await ctx.params), false);
}
