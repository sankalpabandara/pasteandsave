// A small read only MCP server over Streamable HTTP, with no dependencies.
// It speaks both eras of the protocol:
//
//   2026-07-28  stateless: every request names its version in a header and in
//               _meta, there is no handshake and no session, and the server
//               must answer server/discover.
//   2025-11-25, 2025-06-18, 2025-03-26  the older handshake (initialize), which
//               current clients still use. Answered without keeping a session.
//
// Checked against the specification pages for 2026-07-28 on 11 December 2026
// (transports/streamable-http, server/discover, server/tools, changelog).
//
// Kept free of imports so the tests can load it directly. The tools it serves
// are passed in, so nothing here reads a file or the network.

export const MODERN_VERSION = "2026-07-28";
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
export const SUPPORTED_VERSIONS = [MODERN_VERSION, ...LEGACY_VERSIONS];

const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

const CODE = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  headerMismatch: -32020,
  unsupportedVersion: -32022,
} as const;

/** What a tool throws when the caller asked for something it cannot give. The message is shown to the model. */
export class ToolError extends Error {}

export type ToolDef = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Every tool on this server only reads public data. */
  run: (args: Record<string, unknown>) => unknown | Promise<unknown>;
};

export type McpServer = {
  name: string;
  title: string;
  version: string;
  instructions: string;
  tools: ToolDef[];
  /** Web origins allowed to call from a browser. A request with no Origin header is always fine. */
  allowedOrigins: string[];
};

export type McpRequest = {
  method: string;
  header: (name: string) => string | null;
  /** The raw body text. */
  body: string;
};

export type McpReply = {
  status: number;
  headers: Record<string, string>;
  body?: unknown;
};

export const MAX_BODY_BYTES = 100_000;

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function rpcError(status: number, id: unknown, code: number, message: string, data?: unknown, extra: Record<string, string> = {}): McpReply {
  return {
    status,
    headers: { ...JSON_HEADERS, ...extra },
    body: { jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } },
  };
}

function ok(id: unknown, result: unknown): McpReply {
  return { status: 200, headers: { ...JSON_HEADERS }, body: { jsonrpc: "2.0", id, result } };
}

/** Header values that are not plain ASCII are sent as =?base64?...?= in the modern era. */
export function decodeHeaderValue(value: string): string {
  const m = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(value);
  if (!m) return value;
  try {
    return Buffer.from(m[1], "base64").toString("utf8");
  } catch {
    return value;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** What the server tells a client about itself, the same facts in both eras. */
function capabilities(legacy: boolean): Record<string, unknown> {
  return legacy ? { tools: { listChanged: false } } : { tools: {} };
}

function toolList(server: McpServer) {
  return server.tools.map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { title: t.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }));
}

/** The request's version, before any other check: which era it speaks, or why it cannot be served. */
type Era = { kind: "modern" } | { kind: "legacy"; version: string } | { kind: "reject"; reply: McpReply };

function eraOf(req: McpRequest, parsed: Record<string, unknown>, id: unknown): Era {
  const header = req.header("mcp-protocol-version");
  const params = isRecord(parsed.params) ? parsed.params : {};
  const meta = isRecord(params._meta) ? params._meta : {};
  const bodyVersion = meta[META_VERSION];
  if (header === null || header === "") {
    // The modern era requires the header. A body that claims it without the header is malformed.
    if (bodyVersion === MODERN_VERSION) {
      return {
        kind: "reject",
        reply: rpcError(400, id, CODE.headerMismatch, "Header mismatch: the MCP-Protocol-Version header is missing."),
      };
    }
    // Clients older than 2025-06-18 sent no header at all.
    return { kind: "legacy", version: "2025-03-26" };
  }
  if (header === MODERN_VERSION) return { kind: "modern" };
  if (LEGACY_VERSIONS.includes(header)) return { kind: "legacy", version: header };
  return {
    kind: "reject",
    reply: rpcError(400, id, CODE.unsupportedVersion, "Unsupported protocol version", {
      supported: SUPPORTED_VERSIONS,
      requested: header,
    }),
  };
}

/** The modern era repeats the method, the version and the tool name in headers, and they must agree with the body. */
function checkModernHeaders(req: McpRequest, parsed: Record<string, unknown>, id: unknown): McpReply | null {
  const params = isRecord(parsed.params) ? parsed.params : {};
  const meta = isRecord(params._meta) ? params._meta : {};
  if (meta[META_VERSION] !== MODERN_VERSION) {
    return rpcError(400, id, CODE.headerMismatch, `Header mismatch: _meta must carry ${META_VERSION} equal to the header.`);
  }
  const method = req.header("mcp-method");
  if (method !== parsed.method) {
    return rpcError(400, id, CODE.headerMismatch, "Header mismatch: Mcp-Method does not match the request method.");
  }
  if (parsed.method === "tools/call") {
    const name = req.header("mcp-name");
    if (name === null || decodeHeaderValue(name) !== params.name) {
      return rpcError(400, id, CODE.headerMismatch, "Header mismatch: Mcp-Name does not match the tool name.");
    }
  }
  return null;
}

/** A tool's own checks on what it was given: a plain object, known keys only, the right types. */
function checkArguments(tool: ToolDef, args: unknown): { ok: true; value: Record<string, unknown> } | { ok: false; message: string } {
  if (args === undefined || args === null) args = {};
  if (!isRecord(args)) return { ok: false, message: "arguments must be an object" };
  const schema = tool.inputSchema as { properties?: Record<string, { type?: string; enum?: unknown[]; maxLength?: number }>; required?: string[] };
  const props = schema.properties ?? {};
  for (const key of Object.keys(args)) {
    if (!(key in props)) return { ok: false, message: `unknown argument "${key}"` };
  }
  for (const key of schema.required ?? []) {
    if (args[key] === undefined) return { ok: false, message: `"${key}" is required` };
  }
  for (const [key, def] of Object.entries(props)) {
    const v = args[key];
    if (v === undefined) continue;
    if (def.type === "string") {
      if (typeof v !== "string") return { ok: false, message: `"${key}" must be a string` };
      if (def.maxLength !== undefined && v.length > def.maxLength) return { ok: false, message: `"${key}" is too long` };
      if (def.enum && !def.enum.includes(v)) return { ok: false, message: `"${key}" must be one of: ${def.enum.join(", ")}` };
    }
  }
  return { ok: true, value: args };
}

async function callTool(server: McpServer, params: Record<string, unknown>, id: unknown, modern: boolean): Promise<McpReply> {
  const name = params.name;
  const tool = typeof name === "string" ? server.tools.find((t) => t.name === name) : undefined;
  if (!tool) return rpcError(200, id, CODE.invalidParams, `Unknown tool: ${typeof name === "string" ? name.slice(0, 60) : "(no name)"}`);
  const checked = checkArguments(tool, params.arguments);
  if (!checked.ok) return rpcError(200, id, CODE.invalidParams, checked.message);
  const wrap = (r: Record<string, unknown>) => (modern ? { resultType: "complete", ...r } : r);
  try {
    const out = await tool.run(checked.value);
    return ok(id, wrap({ content: [{ type: "text", text: JSON.stringify(out, null, 2) }], structuredContent: out, isError: false }));
  } catch (e) {
    // A tool that refuses a request says so as a result the model can read. Anything else is ours to hide.
    const message = e instanceof ToolError ? e.message : "The tool failed. Try again later.";
    return ok(id, wrap({ content: [{ type: "text", text: message }], isError: true }));
  }
}

export async function handleMcp(server: McpServer, req: McpRequest): Promise<McpReply> {
  if (req.method !== "POST") {
    // The older GET stream and DELETE session are not served; both eras allow a plain 405.
    return { status: 405, headers: { Allow: "POST, OPTIONS", "Cache-Control": "no-store" } };
  }

  const origin = req.header("origin");
  if (origin !== null && !server.allowedOrigins.includes(origin)) {
    return rpcError(403, null, CODE.invalidRequest, "This origin is not allowed.");
  }

  if (req.body.length > MAX_BODY_BYTES) return rpcError(413, null, CODE.invalidRequest, "The request is too large.");

  let parsed: unknown;
  try {
    parsed = JSON.parse(req.body);
  } catch {
    return rpcError(400, null, CODE.parse, "The body is not valid JSON.");
  }
  if (Array.isArray(parsed)) return rpcError(400, null, CODE.invalidRequest, "Batches are not supported. Send one message per request.");
  if (!isRecord(parsed) || parsed.jsonrpc !== "2.0" || typeof parsed.method !== "string") {
    return rpcError(400, null, CODE.invalidRequest, "The body is not a JSON-RPC 2.0 request or notification.");
  }

  const hasId = "id" in parsed;
  const id = hasId ? parsed.id : null;
  if (hasId && typeof id !== "string" && typeof id !== "number") {
    return rpcError(400, null, CODE.invalidRequest, "The id must be a string or a number.");
  }

  // A notification is accepted and ignored: there is no session to update.
  if (!hasId) return { status: 202, headers: { "Cache-Control": "no-store" } };

  const era = eraOf(req, parsed, id);
  if (era.kind === "reject") return era.reply;
  const modern = era.kind === "modern";
  if (modern) {
    const bad = checkModernHeaders(req, parsed, id);
    if (bad) return bad;
  }

  const params = isRecord(parsed.params) ? parsed.params : {};
  const wrap = (r: Record<string, unknown>) => (modern ? { resultType: "complete", ...r } : r);

  switch (parsed.method) {
    case "server/discover":
      return ok(
        id,
        wrap({
          supportedVersions: SUPPORTED_VERSIONS,
          capabilities: capabilities(false),
          _meta: { [META_SERVER_INFO]: { name: server.name, title: server.title, version: server.version } },
          instructions: server.instructions,
          ttlMs: 3_600_000,
          cacheScope: "public",
        }),
      );
    case "initialize": {
      // The older handshake. Answered with the version the client asked for when this server speaks it.
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const version = LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_VERSIONS[0];
      return ok(id, {
        protocolVersion: version,
        capabilities: capabilities(true),
        serverInfo: { name: server.name, title: server.title, version: server.version },
        instructions: server.instructions,
      });
    }
    case "ping":
      // Removed in 2026-07-28, still sent by older clients.
      if (modern) break;
      return ok(id, {});
    case "tools/list":
      return ok(id, wrap({ tools: toolList(server), ...(modern ? { ttlMs: 300_000, cacheScope: "public" } : {}) }));
    case "tools/call":
      return callTool(server, params, id, modern);
  }
  // The modern era answers an unknown method with a 404, the older era with a plain error result.
  return rpcError(modern ? 404 : 200, id, CODE.methodNotFound, `Method not found: ${String(parsed.method).slice(0, 60)}`);
}

/** The origins a browser may call from: this site, and any the owner adds. */
export function allowedOriginsFor(siteUrl: string, extra: string | undefined): string[] {
  const out = new Set<string>();
  try {
    const u = new URL(siteUrl);
    out.add(u.origin);
    if (!u.hostname.startsWith("www.")) out.add(`${u.protocol}//www.${u.host}`);
  } catch {
    // an unusable site address allows nothing extra
  }
  for (const o of (extra ?? "").split(",")) {
    const t = o.trim();
    if (/^https?:\/\/[^/\s]+$/.test(t)) out.add(t);
  }
  return [...out];
}
