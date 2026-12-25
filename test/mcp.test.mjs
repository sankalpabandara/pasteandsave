// The MCP endpoint, the OpenAPI document and the facts JSON.
//
// Run the unit tests:   node --test test/mcp.test.mjs
// Run the live checks:  BASE_URL=http://127.0.0.1:3020 node --test test/mcp.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  LEGACY_VERSIONS,
  MAX_BODY_BYTES,
  MODERN_VERSION,
  SUPPORTED_VERSIONS,
  ToolError,
  allowedOriginsFor,
  decodeHeaderValue,
  handleMcp,
} from "../src/lib/mcp.ts";
import { openApiDoc } from "../src/lib/openapi.ts";
import { FACT_GROUPS, factsPayload } from "../src/content/facts.ts";

const read = (p) => fs.readFileSync(path.join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");

const SITE = "https://pasteandsave.com";
const fakeTools = [
  {
    name: "echo",
    title: "Echo",
    description: "Returns what it was given.",
    inputSchema: {
      type: "object",
      properties: {
        word: { type: "string", maxLength: 10 },
        kind: { type: "string", enum: ["a", "b"] },
      },
      required: ["word"],
      additionalProperties: false,
    },
    run: (a) => ({ said: a.word, kind: a.kind ?? null }),
  },
  { name: "refuse", title: "Refuse", description: "Always refuses.", inputSchema: { type: "object", properties: {} }, run: () => { throw new ToolError("That is not allowed."); } },
  { name: "explode", title: "Explode", description: "Always breaks.", inputSchema: { type: "object", properties: {} }, run: () => { throw new Error("secret path /opt/x/.env exploded"); } },
];
const server = {
  name: "t",
  title: "Test server",
  version: "9.9.9",
  instructions: "Read only.",
  tools: fakeTools,
  allowedOrigins: allowedOriginsFor(SITE, "https://client.example"),
};

/** A request the way a modern client sends it. */
function modern(method, params = {}, over = {}) {
  const body = { jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": MODERN_VERSION, ...(params._meta ?? {}) } }, ...(over.body ?? {}) };
  const headers = { "mcp-protocol-version": MODERN_VERSION, "mcp-method": method, ...(method === "tools/call" ? { "mcp-name": params.name } : {}), ...(over.headers ?? {}) };
  return { method: "POST", header: (n) => headers[n.toLowerCase()] ?? null, body: JSON.stringify(body) };
}
/** A request the way an older client sends it. */
function legacy(method, params, version = "2025-06-18", extra = {}) {
  const headers = { ...(version ? { "mcp-protocol-version": version } : {}), ...extra };
  return { method: "POST", header: (n) => headers[n.toLowerCase()] ?? null, body: JSON.stringify({ jsonrpc: "2.0", id: 7, method, ...(params ? { params } : {}) }) };
}
const raw = (body, headers = {}, method = "POST") => ({ method, header: (n) => headers[n.toLowerCase()] ?? null, body });

// ---------------------------------------------------------------------------
// Transport

test("only POST is served: GET and DELETE get a plain 405", async () => {
  for (const m of ["GET", "DELETE", "PUT"]) {
    const r = await handleMcp(server, raw("", {}, m));
    assert.equal(r.status, 405, m);
    assert.match(r.headers.Allow, /POST/);
  }
});

test("a foreign origin is refused with 403, a missing or allowed one is not", async () => {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal((await handleMcp(server, raw(body, { origin: "https://evil.example" }))).status, 403);
  assert.equal((await handleMcp(server, raw(body, { origin: "http://localhost:3000" }))).status, 403);
  assert.equal((await handleMcp(server, raw(body, { origin: SITE }))).status, 200);
  assert.equal((await handleMcp(server, raw(body, { origin: "https://client.example" }))).status, 200);
  assert.equal((await handleMcp(server, raw(body, {}))).status, 200);
});

test("allowed origins: the site with and without www, plus well formed extras only", () => {
  assert.deepEqual(allowedOriginsFor("https://pasteandsave.com", undefined).sort(), ["https://pasteandsave.com", "https://www.pasteandsave.com"]);
  const o = allowedOriginsFor("https://pasteandsave.com", "https://a.example, not a url, https://b.example/path, http://c.example");
  assert.ok(o.includes("https://a.example") && o.includes("http://c.example"));
  assert.ok(!o.includes("https://b.example/path") && !o.some((x) => x.includes("not a url")));
});

test("bad bodies are refused plainly", async () => {
  const parse = await handleMcp(server, raw("{nope"));
  assert.equal(parse.status, 400);
  assert.equal(parse.body.error.code, -32700);
  for (const body of ["[]", '[{"jsonrpc":"2.0","id":1,"method":"tools/list"}]', '"hi"', "null", '{"jsonrpc":"1.0","id":1,"method":"x"}', '{"jsonrpc":"2.0","id":1}', '{"jsonrpc":"2.0","id":{"a":1},"method":"tools/list"}', '{"jsonrpc":"2.0","id":1,"result":{}}']) {
    const r = await handleMcp(server, raw(body));
    assert.equal(r.status, 400, body);
    assert.equal(r.body.error.code, -32600, body);
  }
  const big = await handleMcp(server, raw("x".repeat(MAX_BODY_BYTES + 1)));
  assert.equal(big.status, 413);
});

test("a notification is accepted with 202 and no body, in either era", async () => {
  const n = JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" });
  const a = await handleMcp(server, raw(n, { "mcp-protocol-version": MODERN_VERSION }));
  const b = await handleMcp(server, raw(n, {}));
  for (const r of [a, b]) {
    assert.equal(r.status, 202);
    assert.equal(r.body, undefined);
  }
});

// ---------------------------------------------------------------------------
// The 2026-07-28 era

test("server/discover answers with versions, capabilities, identity and a cache hint", async () => {
  const r = await handleMcp(server, modern("server/discover"));
  assert.equal(r.status, 200);
  const res = r.body.result;
  assert.equal(res.resultType, "complete");
  assert.deepEqual(res.supportedVersions, SUPPORTED_VERSIONS);
  assert.ok(res.supportedVersions.includes(MODERN_VERSION));
  assert.deepEqual(res.capabilities, { tools: {} });
  assert.equal(res._meta["io.modelcontextprotocol/serverInfo"].name, "t");
  assert.equal(res.cacheScope, "public");
  assert.ok(res.ttlMs > 0);
  assert.equal(r.body.id, 1);
  assert.equal(r.headers["Content-Type"], "application/json");
});

test("modern requests must carry matching headers", async () => {
  const noMethod = await handleMcp(server, modern("tools/list", {}, { headers: { "mcp-method": "" } }));
  assert.equal(noMethod.status, 400);
  assert.equal(noMethod.body.error.code, -32020);
  const wrongMethod = await handleMcp(server, modern("tools/list", {}, { headers: { "mcp-method": "tools/call" } }));
  assert.equal(wrongMethod.body.error.code, -32020);
  const metaMismatch = await handleMcp(server, modern("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "2025-11-25" } }));
  assert.equal(metaMismatch.status, 400);
  assert.equal(metaMismatch.body.error.code, -32020);
  const wrongName = await handleMcp(server, modern("tools/call", { name: "echo", arguments: { word: "x" } }, { headers: { "mcp-name": "refuse" } }));
  assert.equal(wrongName.body.error.code, -32020);
  const noName = await handleMcp(server, modern("tools/call", { name: "echo", arguments: { word: "x" } }, { headers: { "mcp-name": null } }));
  assert.equal(noName.status, 400);
});

test("a body that claims the modern version with no header is refused", async () => {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": MODERN_VERSION } } });
  const r = await handleMcp(server, raw(body, {}));
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, -32020);
});

test("an unsupported version gets 400 with the versions the server speaks", async () => {
  for (const v of ["2024-11-05", "2099-01-01", "junk"]) {
    const r = await handleMcp(server, legacy("tools/list", undefined, v));
    assert.equal(r.status, 400, v);
    assert.equal(r.body.error.code, -32022);
    assert.deepEqual(r.body.error.data.supported, SUPPORTED_VERSIONS);
    assert.equal(r.body.error.data.requested, v);
  }
});

test("the base64 header form of a tool name is decoded before it is compared", async () => {
  assert.equal(decodeHeaderValue("=?base64?ZWNobw==?="), "echo");
  assert.equal(decodeHeaderValue("echo"), "echo");
  assert.equal(decodeHeaderValue("=?base64?%%%?="), "=?base64?%%%?=");
  const r = await handleMcp(server, modern("tools/call", { name: "echo", arguments: { word: "hi" } }, { headers: { "mcp-name": "=?base64?ZWNobw==?=" } }));
  assert.equal(r.status, 200);
  assert.equal(r.body.result.structuredContent.said, "hi");
});

test("modern: an unknown method is a 404 and ping no longer exists", async () => {
  const unknown = await handleMcp(server, modern("resources/list"));
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, -32601);
  const ping = await handleMcp(server, modern("ping"));
  assert.equal(ping.status, 404);
});

// ---------------------------------------------------------------------------
// The older era

test("initialize is answered with the version the client asked for, and no session is minted", async () => {
  for (const v of LEGACY_VERSIONS) {
    const r = await handleMcp(server, legacy("initialize", { protocolVersion: v, capabilities: {}, clientInfo: { name: "c", version: "1" } }, null));
    assert.equal(r.status, 200);
    assert.equal(r.body.result.protocolVersion, v);
    assert.deepEqual(r.body.result.capabilities, { tools: { listChanged: false } });
    assert.equal(r.body.result.serverInfo.name, "t");
    assert.equal(r.body.result.resultType, undefined, "older clients get no new fields");
    assert.equal(r.headers["Mcp-Session-Id"], undefined);
  }
  const unknown = await handleMcp(server, legacy("initialize", { protocolVersion: "2099-01-01" }, null));
  assert.equal(unknown.body.result.protocolVersion, LEGACY_VERSIONS[0]);
});

test("older clients can ping, list and call, with or without the version header", async () => {
  for (const v of [null, "2025-03-26", "2025-06-18", "2025-11-25"]) {
    const ping = await handleMcp(server, legacy("ping", undefined, v));
    assert.deepEqual(ping.body.result, {}, String(v));
    const list = await handleMcp(server, legacy("tools/list", undefined, v));
    assert.equal(list.body.result.tools.length, 3);
    assert.equal(list.body.result.resultType, undefined);
    const call = await handleMcp(server, legacy("tools/call", { name: "echo", arguments: { word: "yo" } }, v));
    assert.equal(call.body.result.isError, false);
    assert.equal(call.body.result.structuredContent.said, "yo");
  }
});

test("older era: an unknown method is a plain error result, not a 404", async () => {
  const r = await handleMcp(server, legacy("resources/list", undefined));
  assert.equal(r.status, 200);
  assert.equal(r.body.error.code, -32601);
});

// ---------------------------------------------------------------------------
// Tools

test("every tool is listed as read only, with its schema", async () => {
  const r = await handleMcp(server, modern("tools/list"));
  assert.equal(r.body.result.resultType, "complete");
  assert.equal(r.body.result.cacheScope, "public");
  for (const t of r.body.result.tools) {
    assert.equal(t.annotations.readOnlyHint, true, t.name);
    assert.equal(t.annotations.destructiveHint, false, t.name);
    assert.equal(t.annotations.openWorldHint, false, t.name);
    assert.equal(t.inputSchema.type, "object");
  }
  assert.deepEqual(r.body.result.tools.map((t) => t.name), ["echo", "refuse", "explode"], "a fixed order helps client caches");
});

test("arguments are checked before a tool runs", async () => {
  const bad = [
    [{ name: "nope", arguments: {} }, /Unknown tool/],
    [{ name: "echo", arguments: {} }, /"word" is required/],
    [{ name: "echo", arguments: { word: 5 } }, /must be a string/],
    [{ name: "echo", arguments: { word: "x".repeat(11) } }, /too long/],
    [{ name: "echo", arguments: { word: "x", kind: "z" } }, /one of: a, b/],
    [{ name: "echo", arguments: { word: "x", extra: 1 } }, /unknown argument "extra"/],
    [{ name: "echo", arguments: [1] }, /must be an object/],
  ];
  for (const [params, message] of bad) {
    const r = await handleMcp(server, modern("tools/call", params, { headers: { "mcp-name": params.name ?? "" } }));
    assert.equal(r.body.error?.code, -32602, JSON.stringify(params));
    assert.match(r.body.error.message, message);
  }
});

test("a call with no tool name is refused, whichever era", async () => {
  const old = await handleMcp(server, legacy("tools/call", { arguments: {} }));
  assert.equal(old.body.error.code, -32602);
  const modernNoName = await handleMcp(server, modern("tools/call", { arguments: {} }));
  assert.equal(modernNoName.body.error.code, -32020, "the header and the body disagree before the tool is looked up");
});

test("a tool that refuses says so to the model, and one that breaks hides why", async () => {
  const refuse = await handleMcp(server, modern("tools/call", { name: "refuse" }));
  assert.equal(refuse.body.result.isError, true);
  assert.equal(refuse.body.result.content[0].text, "That is not allowed.");
  const boom = await handleMcp(server, modern("tools/call", { name: "explode" }));
  assert.equal(boom.body.result.isError, true);
  assert.ok(!JSON.stringify(boom.body).includes("/opt/x"), "internal details never reach the caller");
});

test("a result carries the answer as text and as structured data", async () => {
  const r = await handleMcp(server, modern("tools/call", { name: "echo", arguments: { word: "hi", kind: "a" } }));
  const res = r.body.result;
  assert.equal(res.resultType, "complete");
  assert.deepEqual(res.structuredContent, { said: "hi", kind: "a" });
  assert.deepEqual(JSON.parse(res.content[0].text), res.structuredContent);
  assert.equal(res.content[0].type, "text");
});

// ---------------------------------------------------------------------------
// What the site's own tools may do

const toolsSource = read("src/lib/mcp-tools.ts");

test("the site's tools make no outbound requests and run no commands", () => {
  assert.ok(!/\bfetch\(|node:https?|child_process|http\.get|XMLHttpRequest|axios/.test(toolsSource));
  assert.ok(!/writeFile|appendFile|unlink|rmSync|mkdir/.test(toolsSource), "read only on disk too");
});

test("the endpoint is rate limited and reads no body that is declared too big", () => {
  const route = read("src/app/mcp/route.ts");
  assert.match(route, /rateLimit\(`mcp:/);
  assert.match(route, /MAX_BODY_BYTES/);
  assert.match(route, /export const GET = answer/);
});

test("tool text follows the site's writing rules", () => {
  const BANNED = /\b(seamless|robust|leverage|elevate|unlock|empower|streamline|cutting.edge|revolutionis|delve|tapestry|game.changer)/i;
  const strings = [...(toolsSource + read("src/content/assistant-tools.ts")).matchAll(/(?:title|description|instructions|TOOLS_INSTRUCTIONS)(?::| =)\s*\n?\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(strings.length >= 10, "found the tool text");
  for (const s of strings) {
    assert.ok(!/[–—]/.test(s) && !/ - /.test(s), `dash in: ${s.slice(0, 50)}`);
    assert.ok(!BANNED.test(s), `stock word in: ${s.slice(0, 50)}`);
  }
});

// ---------------------------------------------------------------------------
// The facts payload and the OpenAPI document

test("the facts payload carries public fields only, and every open question", () => {
  const p = factsPayload();
  assert.ok(p.facts.length >= 17);
  for (const f of p.facts) {
    assert.deepEqual(Object.keys(f).sort(), ["id", "recheckWhen", "scope", "source", "statement", "topic", "verified"]);
    assert.ok(/^https?:\/\//.test(f.source) || f.source.startsWith("Enforced by the service itself"), f.id);
  }
  assert.ok(!JSON.stringify(p).includes("src/"), "no repo paths");
  assert.ok(p.openQuestions.length >= 3);
  const one = factsPayload("limits");
  assert.ok(one.facts.length > 0 && one.facts.every((f) => f.topic === "limits"));
  assert.ok(one.openQuestions.length === p.openQuestions.length, "a topic never hides a warning");
  assert.equal(factsPayload("nonsense"), null);
  assert.equal(factsPayload("all").facts.length, p.facts.length);
});

test("the OpenAPI document is well formed and honest about its endpoints", () => {
  const doc = openApiDoc(SITE, FACT_GROUPS.map((g) => g.key));
  assert.equal(doc.openapi, "3.1.0");
  assert.equal(doc.servers[0].url, SITE);
  const ids = [];
  for (const [p, item] of Object.entries(doc.paths)) {
    assert.ok(p.startsWith("/api/"), p);
    assert.deepEqual(Object.keys(item), ["get"], "read only: GET and nothing else");
    ids.push(item.get.operationId);
    assert.ok(item.get.description.length <= 300, `${p} description is ${item.get.description.length} characters`);
    assert.ok(item.get.summary.length <= 100);
    assert.ok(item.get.responses["200"]);
  }
  assert.equal(new Set(ids).size, ids.length, "operation ids are unique");
  const topics = doc.paths["/api/facts"].get.parameters[0].schema.enum;
  assert.deepEqual(topics, ["all", ...FACT_GROUPS.map((g) => g.key)]);
});

// ---------------------------------------------------------------------------
// Against a running server

const BASE = process.env.BASE_URL;
const live = BASE ? test : test.skip;

let n = 0;
async function rpc(method, params, { era = "modern", headers = {} } = {}) {
  const id = ++n;
  const h = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "X-Forwarded-For": "203.0.113.10", ...headers };
  let body;
  if (era === "modern") {
    h["MCP-Protocol-Version"] = MODERN_VERSION;
    h["Mcp-Method"] = method;
    if (method === "tools/call") h["Mcp-Name"] = params.name;
    body = { jsonrpc: "2.0", id, method, params: { ...(params ?? {}), _meta: { "io.modelcontextprotocol/protocolVersion": MODERN_VERSION, "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} } } };
  } else {
    h["MCP-Protocol-Version"] = "2025-06-18";
    body = { jsonrpc: "2.0", id, method, ...(params ? { params } : {}) };
  }
  const res = await fetch(BASE + "/mcp", { method: "POST", headers: h, body: JSON.stringify(body) });
  const text = await res.text();
  return { res, json: text ? JSON.parse(text) : null };
}
const call = async (name, args = {}) => (await rpc("tools/call", { name, arguments: args })).json.result;

live("/mcp: discover, initialize and tools/list work, with the five tools", async () => {
  const d = await rpc("server/discover");
  assert.equal(d.res.status, 200);
  assert.equal(d.json.result.resultType, "complete");
  assert.deepEqual(d.json.result.supportedVersions, SUPPORTED_VERSIONS);
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }, { era: "legacy" });
  assert.equal(init.json.result.protocolVersion, "2025-06-18");
  const list = await rpc("tools/list");
  assert.deepEqual(list.json.result.tools.map((t) => t.name), ["get_service_facts", "check_site_support", "get_platform_status", "get_sticker_bot_status", "get_page_markdown"]);
  for (const t of list.json.result.tools) assert.equal(t.annotations.readOnlyHint, true);
});

live("/mcp: get_service_facts returns the record and its open questions", async () => {
  const r = await call("get_service_facts");
  assert.equal(r.isError, false);
  assert.ok(r.structuredContent.facts.length >= 17);
  assert.ok(r.structuredContent.openQuestions.some((q) => q.id === "no-limits-wording"));
  const one = await call("get_service_facts", { topic: "limits" });
  assert.ok(one.structuredContent.facts.every((f) => f.topic === "limits"));
  const bad = (await rpc("tools/call", { name: "get_service_facts", arguments: { topic: "x" } })).json;
  assert.equal(bad.error.code, -32602);
});

live("/mcp: check_site_support says yes to listed sites, never opens a link, and refuses non addresses", async () => {
  const vimeo = await call("check_site_support", { site: "vimeo.com" });
  assert.equal(vimeo.structuredContent.listed, true);
  assert.equal(vimeo.structuredContent.matchedName, "Vimeo");
  const tt = await call("check_site_support", { site: "https://www.tiktok.com/@someone/video/123" });
  assert.equal(tt.structuredContent.host, "tiktok.com");
  assert.equal(tt.structuredContent.status.slug, "tiktok");
  const unlisted = await call("check_site_support", { site: "totally-unknown-site-example.com" });
  assert.equal(unlisted.structuredContent.listed, false);
  assert.match(unlisted.structuredContent.note, /can still work|often work/);
  for (const site of ["not a url", "localhost", "http://127.0.0.1:4100/admin", "file:///etc/passwd", "javascript:alert(1)", "http://[::1]/"]) {
    const r = await call("check_site_support", { site });
    assert.equal(r.isError, true, site);
  }
});

live("/mcp: get_platform_status, the sticker bot and page Markdown", async () => {
  const all = await call("get_platform_status");
  assert.equal(all.structuredContent.platforms.length, 12);
  const yt = await call("get_platform_status", { platform: "YouTube" });
  assert.equal(yt.structuredContent.platforms.length, 1);
  assert.equal((await call("get_platform_status", { platform: "nope" })).isError, true);
  const bot = await call("get_sticker_bot_status");
  assert.equal(typeof bot.structuredContent.ready, "boolean");
  assert.deepEqual(Object.keys(bot.structuredContent).sort(), ["page", "ready"]);
  const page = await call("get_page_markdown", { path: "/whatsapp-audio-sticker-maker" });
  assert.match(page.structuredContent.markdown, /^# /);
  assert.equal(page.structuredContent.canonicalUrl, "https://pasteandsave.com/whatsapp-audio-sticker-maker");
  const status = await call("get_page_markdown", { path: "/status" });
  assert.match(status.structuredContent.markdown, /^# Is PasteAndSave working today\?/);
  for (const p of ["/nope", "/../../etc/passwd", "nope", "/api/health", "/admin", "/blog/does-not-exist"]) {
    assert.equal((await call("get_page_markdown", { path: p })).isError, true, p);
  }
});

live("/mcp: wrong methods, origins and versions are refused", async () => {
  assert.equal((await fetch(BASE + "/mcp")).status, 405);
  assert.equal((await fetch(BASE + "/mcp", { method: "DELETE" })).status, 405);
  const evil = await fetch(BASE + "/mcp", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" });
  assert.equal(evil.status, 403);
  assert.equal(evil.headers.get("access-control-allow-origin"), null, "no CORS grant for a foreign origin");
  const pre = await fetch(BASE + "/mcp", { method: "OPTIONS", headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" } });
  assert.equal(pre.status, 403);
  const own = await fetch(BASE + "/mcp", { method: "OPTIONS", headers: { Origin: "https://pasteandsave.com", "Access-Control-Request-Method": "POST" } });
  assert.equal(own.status, 204);
  assert.equal(own.headers.get("access-control-allow-origin"), "https://pasteandsave.com");
  const old = await fetch(BASE + "/mcp", { method: "POST", headers: { "Content-Type": "application/json", "MCP-Protocol-Version": "2024-11-05" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
  assert.equal(old.status, 400);
  assert.equal((await old.json()).error.code, -32022);
});

live("/mcp is rate limited per address, and the limit leaves other addresses alone", async () => {
  const flood = { "Content-Type": "application/json", "MCP-Protocol-Version": "2025-06-18", "X-Forwarded-For": "203.0.113.99" };
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
  let limited = 0;
  for (let i = 0; i < 130; i++) {
    const r = await fetch(BASE + "/mcp", { method: "POST", headers: flood, body });
    if (r.status === 429) {
      limited++;
      assert.equal(r.headers.get("retry-after"), "60");
    }
  }
  assert.ok(limited >= 5, `expected the limit to bite, saw ${limited} refusals`);
  const other = await fetch(BASE + "/mcp", { method: "POST", headers: { ...flood, "X-Forwarded-For": "203.0.113.100" }, body });
  assert.equal(other.status, 200);
});

live("/api/facts and /openapi.json work, and every path the OpenAPI names answers", async () => {
  const facts = await fetch(BASE + "/api/facts");
  assert.equal(facts.status, 200);
  assert.equal(facts.headers.get("access-control-allow-origin"), "*");
  const limits = await (await fetch(BASE + "/api/facts?topic=limits")).json();
  assert.ok(limits.facts.length > 0 && limits.facts.every((f) => f.topic === "limits"));
  assert.equal((await fetch(BASE + "/api/facts?topic=zzz")).status, 400);
  const res = await fetch(BASE + "/openapi.json");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /application\/json/);
  const doc = await res.json();
  assert.equal(doc.openapi, "3.1.0");
  for (const p of Object.keys(doc.paths)) {
    const r = await fetch(BASE + p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get("content-type"), /application\/json/, p);
  }
});
