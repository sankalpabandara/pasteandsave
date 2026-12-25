import { TOOLS_PER_MINUTE } from "@/content/assistant-tools";
import { handleMcp, MAX_BODY_BYTES } from "@/lib/mcp";
import { buildMcpServer } from "@/lib/mcp-tools";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The MCP endpoint (Streamable HTTP). Read only, no accounts, no sessions.
// The protocol itself is in src/lib/mcp.ts; this file only reads the request,
// limits how often one address may call, and writes the reply.

const server = buildMcpServer();

function corsFor(origin: string | null): Record<string, string> {
  if (origin === null || !server.allowedOrigins.includes(origin)) return {};
  return { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
}

async function answer(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  const length = Number(request.headers.get("content-length") ?? "0");
  // Refuse before reading a body that is already declared too big.
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "The request is too large." } },
      { status: 413, headers: { "Cache-Control": "no-store", ...corsFor(origin) } },
    );
  }
  if (request.method === "POST" && !rateLimit(`mcp:${clientIp(request)}`, TOOLS_PER_MINUTE, 60_000)) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Too many requests. Try again in a minute." } },
      { status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store", ...corsFor(origin) } },
    );
  }
  const body = request.method === "POST" ? await request.text() : "";
  const reply = await handleMcp(server, {
    method: request.method,
    header: (name) => request.headers.get(name),
    body,
  });
  const headers = { ...reply.headers, ...corsFor(origin) };
  if (reply.body === undefined) return new Response(null, { status: reply.status, headers });
  return new Response(JSON.stringify(reply.body), { status: reply.status, headers });
}

export const POST = answer;
// Neither the old GET stream nor the DELETE session end is served: both get the plain 405.
export const GET = answer;
export const DELETE = answer;

export function OPTIONS(request: Request) {
  const origin = request.headers.get("origin");
  const cors = corsFor(origin);
  // A browser asks first. Only an allowed origin is told it may go ahead.
  if (Object.keys(cors).length === 0) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      ...cors,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Max-Age": "86400",
    },
  });
}
