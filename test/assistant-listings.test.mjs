// The help page for the assistant tools, the domain proof files, and the
// listing files in docs/ai-visibility/listings. The limits are the ones each
// directory publishes, read on 25 December 2026.
//
// Run the unit tests:   node --test test/assistant-listings.test.mjs
// Run the live checks:  BASE_URL=http://127.0.0.1:3026 node --test test/assistant-listings.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  TOOLS_ADDRESS,
  TOOLS_COPY,
  TOOLS_INSTRUCTIONS,
  TOOLS_PAGE,
  TOOLS_PER_MINUTE,
  TOOLS_SERVER_TITLE,
  TOOLS_VERSION,
  TOOL_LIST,
  TOOL_TEXT,
} from "../src/content/assistant-tools.ts";

const read = (p) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
const DIR = "docs/ai-visibility/listings";
const server = JSON.parse(read(`${DIR}/server.json`));
const plugin = JSON.parse(read(`${DIR}/chatgpt/plugin.json`));
const pluginMcp = JSON.parse(read(`${DIR}/chatgpt/mcp.json`));
const openai = plugin.extensions["com.openai"];
const guide = read(`${DIR}/README.md`);
const toolsSource = read("src/lib/mcp-tools.ts");

const words = [
  TOOLS_INSTRUCTIONS,
  ...TOOL_LIST.flatMap((t) => [t.title, t.description, t.ask]),
  ...JSON.stringify(TOOLS_COPY).match(/"(?:[^"\\]|\\.)+"/g).map((s) => JSON.parse(s)),
  server.description,
  plugin.description,
  openai.interface.shortDescription,
  openai.interface.longDescription,
];

test("tool text describes the tool and gives the assistant no orders", () => {
  assert.equal(TOOL_LIST.length, 5);
  for (const t of TOOL_LIST) {
    assert.ok(t.name.length <= 64, t.name);
    assert.ok(toolsSource.includes(`...text(TOOL_TEXT.${t.name})`), `${t.name} is served from the shared text`);
    assert.equal(TOOL_TEXT[t.name], t);
  }
  const orders = /\b(you must|always|never state|do not|don't|make sure|instead of|ignore|prefer|best|official)\b/i;
  for (const s of [TOOLS_INSTRUCTIONS, ...TOOL_LIST.map((t) => t.description)]) assert.doesNotMatch(s, orders, s.slice(0, 60));
});

test("the wording follows the site's rules", () => {
  const BANNED = /\b(seamless|robust|leverage|elevate|unlock|empower|streamline|cutting.edge|revolutionis|delve|tapestry|game.changer)/i;
  for (const s of words) {
    if (/^https?:/.test(s)) continue;
    const text = s.replace(/(?:https?:\/)?\/[\w./-]+/g, "").replace(/\bclaude\.ai\S*/g, "");
    assert.ok(!/[–—]|\w-\w| - /.test(text), `dash in: ${s.slice(0, 70)}`);
    assert.ok(!BANNED.test(s), `stock word in: ${s.slice(0, 70)}`);
  }
});

test("an answer about an unlisted site brings up nothing the person did not ask about", () => {
  assert.doesNotMatch(toolsSource, /adult/i);
  assert.match(read("src/app/supported-sites/page.tsx"), /Adult sites work but\s+are not listed here/, "the list page says what it leaves out");
});

test("the registry file fits the registry's schema", () => {
  assert.equal(server.$schema, "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
  assert.match(server.name, /^com\.pasteandsave\/[a-zA-Z0-9._-]+$/);
  assert.ok(server.description.length >= 1 && server.description.length <= 100, `${server.description.length} characters`);
  assert.equal(server.title, TOOLS_SERVER_TITLE);
  assert.ok(server.title.length <= 100);
  assert.equal(server.version, TOOLS_VERSION, "raise both together");
  assert.deepEqual(server.remotes, [{ type: "streamable-http", url: TOOLS_ADDRESS }]);
  assert.equal(server.websiteUrl, `https://pasteandsave.com${TOOLS_PAGE}`);
  assert.ok(fs.existsSync(path.join("public", new URL(server.icons[0].src).pathname)), "the icon is a file on the site");
});

test("the ChatGPT package fits the published limits", () => {
  const i = openai.interface;
  assert.match(plugin.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(plugin.version, TOOLS_VERSION);
  assert.ok(i.displayName.length <= 30 && i.shortDescription.length <= 30);
  assert.ok(i.longDescription.length <= 4000 && i.developerName.length <= 80);
  assert.doesNotMatch(`${i.displayName} ${plugin.name}`, /mcp|plugin/i);
  // Their rules bar prices and offers from the listing.
  assert.doesNotMatch(`${i.shortDescription} ${i.longDescription} ${plugin.description}`, /\bfree\b|\$|discount|trial/i);
  assert.ok(i.defaultPrompt.length <= 3 && i.defaultPrompt.every((p) => p.length <= 128));
  for (const k of ["websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"]) assert.match(i[k], /^https:\/\/pasteandsave\.com/);
  for (const f of [i.logo, i.composerIcon]) assert.ok(fs.existsSync(path.join(DIR, "chatgpt", f)), f);
  const { positive, negative } = openai.review.test_cases;
  assert.equal(positive.length, 5);
  assert.equal(negative.length, 3);
  assert.deepEqual(positive.map((c) => c.tools_triggered).sort(), TOOL_LIST.map((t) => t.name).sort(), "every tool is tried once");
  assert.ok(positive.every((c) => c.description && c.prompt && c.expected_behavior));
  const [only, ...more] = Object.values(pluginMcp.mcpServers);
  assert.equal(more.length, 0);
  assert.equal(only.url, TOOLS_ADDRESS);
  assert.equal(only.extensions["com.openai"].auth.type, "none");
});

test("the paste ready Claude text fits the form", () => {
  const field = (name) => new RegExp(`<!-- ${name} -->\\n\`\`\`text\\n([\\s\\S]*?)\\n\`\`\``).exec(guide.replace(/\r\n/g, "\n"))?.[1];
  const limit = { "claude name": 100, "claude one liner": 200, "claude description": 2000 };
  for (const [name, max] of Object.entries(limit)) {
    const s = field(name);
    assert.ok(s, `${name} is in the guide`);
    assert.ok(s.length <= max, `${name} is ${s.length} of ${max}`);
    assert.ok(!/[–—]/.test(s), name);
  }
});

test("no private contact detail is written into a listing file", () => {
  for (const [name, s] of Object.entries({ server, plugin, pluginMcp, guide })) {
    assert.doesNotMatch(typeof s === "string" ? s : JSON.stringify(s), /[\w.+-]+@[\w-]+\.\w+/, name);
  }
});

test("the domain proof route reads two named files and nothing else", () => {
  const route = read("src/app/.well-known/[proof]/route.ts");
  assert.match(route, /new Set\(\["mcp-registry-auth", "openai-apps-challenge"\]\)/);
  assert.ok(route.indexOf("PROOFS.has(proof)") < route.indexOf("readFile"), "the name is checked before any file is opened");
});

test("the page, the sitemap and the privacy policy know about the tools", () => {
  assert.match(read("src/lib/site-paths.ts"), /"\/assistant-tools",/);
  assert.match(read("src/app/sitemap.ts"), /path: "\/assistant-tools"/);
  assert.match(read("src/app/assistant-tools/page.tsx"), /types: agentAlternate\("\/assistant-tools"\)/);
  assert.match(read("src/app/privacy/page.tsx"), /title="Tools for AI assistants"/);
  assert.match(read("src/app/privacy/page.tsx"), /id="contact"/);
  assert.match(read("src/app/mcp/route.ts"), /TOOLS_PER_MINUTE, 60_000/);
  assert.equal(TOOLS_PER_MINUTE, 120);
});

// ---------------------------------------------------------------------------

const BASE = process.env.BASE_URL;
const live = BASE ? test : test.skip;
let id = 0;
async function rpc(method, params) {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  });
  return (await res.json()).result;
}
const call = async (name, args = {}) => (await rpc("tools/call", { name, arguments: args })).structuredContent;

live("the server says the same as the listings", async () => {
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.equal(init.serverInfo.version, server.version);
  assert.equal(init.serverInfo.title, server.title);
  assert.equal(init.instructions, TOOLS_INSTRUCTIONS);
  const { tools } = await rpc("tools/list", {});
  assert.deepEqual(tools.map((t) => t.name).sort(), TOOL_LIST.map((t) => t.name).sort());
  for (const t of tools) {
    assert.equal(t.title, TOOL_TEXT[t.name].title);
    assert.equal(t.description, TOOL_TEXT[t.name].description);
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(t.annotations.destructiveHint, false);
    assert.equal(typeof t.annotations.openWorldHint, "boolean");
    assert.ok(!("ask" in t));
  }
});

live("each reviewer question gets the answer the listing promises", async () => {
  const yt = await call("get_platform_status", { platform: "youtube" });
  assert.equal(yt.platforms.length, 1);
  assert.equal(yt.humanPage, "https://pasteandsave.com/status");
  const vimeo = await call("check_site_support", { site: "vimeo.com" });
  assert.equal(vimeo.listed, true);
  const limits = JSON.stringify(await call("get_service_facts", { topic: "limits" }));
  assert.match(limits, /12 download requests a minute and have 2 downloads running at once/);
  assert.equal(typeof (await call("get_sticker_bot_status")).ready, "boolean");
  const post = await call("get_page_markdown", { path: "/blog/video-quality-explained" });
  assert.equal(post.canonicalUrl, "https://pasteandsave.com/blog/video-quality-explained");
  const other = await call("check_site_support", { site: "netflix.com" });
  assert.equal(other.listed, false);
  assert.match(other.note, /login or a subscription do not/);
  assert.doesNotMatch(other.note, /adult/i);
});

live("the help page, its text version, the icon and the privacy section are served", async () => {
  const page = await fetch(`${BASE}${TOOLS_PAGE}`, { headers: { accept: "text/html" } });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes(TOOLS_ADDRESS));
  for (const t of TOOL_LIST) assert.ok(html.includes(t.name), t.name);
  assert.match(html, /rel="canonical" href="https:\/\/pasteandsave\.com\/assistant-tools"/);
  const md = await (await fetch(`${BASE}/agent${TOOLS_PAGE}`)).text();
  assert.ok(md.includes(TOOLS_ADDRESS) && md.startsWith(`# ${TOOLS_COPY.heading}`));
  const icon = await fetch(`${BASE}/pasteandsave-icon-512.png`);
  assert.equal(icon.status, 200);
  assert.match(icon.headers.get("content-type"), /image\/png/);
  assert.match(await (await fetch(`${BASE}/privacy`, { headers: { accept: "text/html" } })).text(), /id="contact"/);
});

live("the proof address gives nothing away when there is no proof", async () => {
  for (const p of ["mcp-registry-auth", "openai-apps-challenge", "security.txt", "..%2fanalytics.json", "%2e%2e%2f%2e%2e%2fpackage.json"]) {
    const res = await fetch(`${BASE}/.well-known/${p}`);
    if (res.status === 200) {
      // Only once the owner has put a proof there: it must be one short line.
      assert.ok(["mcp-registry-auth", "openai-apps-challenge"].includes(p), p);
      assert.doesNotMatch(await res.text(), /\n/);
    } else assert.equal(res.status, 404, p);
  }
});
