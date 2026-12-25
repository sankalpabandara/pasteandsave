import { TOOLS_INSTRUCTIONS, TOOLS_SERVER_TITLE, TOOLS_VERSION, TOOL_TEXT, type ToolText } from "@/content/assistant-tools";
import { factsPayload, FACT_GROUPS } from "@/content/facts";
import { agentDocFor, statusDoc } from "@/lib/agent-view";
import { allowedOriginsFor, ToolError, type McpServer, type ToolDef } from "@/lib/mcp";
import { PLATFORMS, platformOfHost } from "@/lib/platform-health";
import { SITE_URL } from "@/lib/site";
import { platformJson } from "@/lib/status-json";
import { getHealth, readStatusLog } from "@/lib/status-store";
import { readBotStatus } from "@/lib/sticker-codes";
import { SUPPORTED_SITES, SUPPORTED_SITES_BUILT } from "@/lib/supported-sites";

// The tools the MCP endpoint offers. All of them only read public information
// that is already on the site, and none of them fetches an address a caller
// supplies, so there is nothing here to point at a private network.

const base = SITE_URL.replace(/\/$/, "");

const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const NAMES = (() => {
  const map = new Map<string, string>();
  for (const s of SUPPORTED_SITES) map.set(normalise(s), s);
  return map;
})();

const SECOND_LEVEL = new Set(["co", "com", "org", "net", "ac", "gov", "edu", "or", "ne"]);

/** A hostname from whatever a caller typed: a link, or a bare name like "vimeo.com". */
function hostFrom(input: string): string | null {
  const text = input.trim();
  if (!text || text.length > 300) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase().replace(/^www[.]/, "");
    return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

/** The part of a hostname that names the site: "vm.tiktok.com" gives "tiktok", "bbc.co.uk" gives "bbc". */
function labelOf(host: string): string {
  const parts = host.split(".");
  if (parts.length >= 3 && SECOND_LEVEL.has(parts[parts.length - 2])) return parts[parts.length - 3];
  return parts[parts.length - 2] ?? parts[0];
}

/** The name and wording of a tool, without the example question, which is for people. */
const text = ({ name, title, description }: ToolText) => ({ name, title, description });

const tools: ToolDef[] = [
  {
    ...text(TOOL_TEXT.get_service_facts),
    inputSchema: {
      type: "object",
      properties: {
        topic: {
          type: "string",
          description: "One topic, or all.",
          enum: ["all", ...FACT_GROUPS.map((g) => g.key)],
        },
      },
      additionalProperties: false,
    },
    run: (args) => factsPayload(typeof args.topic === "string" ? args.topic : undefined),
  },
  {
    ...text(TOOL_TEXT.check_site_support),
    inputSchema: {
      type: "object",
      properties: {
        site: { type: "string", description: "A link or a site address, such as vimeo.com.", maxLength: 300 },
      },
      required: ["site"],
      additionalProperties: false,
    },
    run: async (args) => {
      const host = hostFrom(String(args.site));
      if (!host) throw new ToolError("That is not a web address. Give a link or a site name such as vimeo.com.");
      const platform = platformOfHost(host);
      const matched = NAMES.get(normalise(host)) ?? NAMES.get(normalise(labelOf(host))) ?? (platform ? NAMES.get(normalise(platform.name)) : undefined) ?? null;
      const health = platform ? (await getHealth()).platforms.find((p) => p.slug === platform.slug) : undefined;
      return {
        host,
        listed: matched !== null || platform !== null,
        matchedName: matched ?? platform?.name ?? null,
        status: health ? platformJson(health, base) : null,
        note:
          matched || platform
            ? "This site is supported. A link can still fail if the post is private, removed or age restricted."
            : "This site is not on the published list. Pages that use a plain video file or a common player can still work. Sites that need a login or a subscription do not. The list page says what the list leaves out.",
        listPage: `${base}/supported-sites`,
        listBuilt: SUPPORTED_SITES_BUILT,
        listedSites: SUPPORTED_SITES.length,
      };
    },
  },
  {
    ...text(TOOL_TEXT.get_platform_status),
    inputSchema: {
      type: "object",
      properties: {
        platform: { type: "string", description: "A site such as youtube, tiktok, instagram, facebook or x.", maxLength: 40 },
      },
      additionalProperties: false,
    },
    run: async (args) => {
      const [report, log] = await Promise.all([getHealth(), readStatusLog()]);
      const wanted = typeof args.platform === "string" ? normalise(args.platform) : "";
      const rows = report.platforms.filter((p) => !wanted || normalise(p.slug) === wanted || normalise(p.name) === wanted);
      if (wanted && rows.length === 0) {
        throw new ToolError(`No status for that site. Sites with a status: ${PLATFORMS.map((p) => p.slug).join(", ")}.`);
      }
      return {
        generatedAt: new Date(report.generatedAt).toISOString(),
        platforms: rows.map((p) => platformJson(p, base)),
        recentChanges: log.changes.filter((c) => !wanted || rows.some((r) => r.slug === c.slug)).slice(0, 10),
        humanPage: `${base}/status`,
      };
    },
  },
  {
    ...text(TOOL_TEXT.get_sticker_bot_status),
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: () => ({ ready: readBotStatus() !== null, page: `${base}/whatsapp-audio-sticker-maker` }),
  },
  {
    ...text(TOOL_TEXT.get_page_markdown),
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "A page path starting with a slash.", maxLength: 200 },
      },
      required: ["path"],
      additionalProperties: false,
    },
    run: async (args) => {
      const raw = String(args.path).trim();
      const path = raw.split(/[?#]/)[0];
      if (!path.startsWith("/")) throw new ToolError("The path must start with a slash, such as /status.");
      let doc = null;
      if (path === "/status") {
        const [report, log] = await Promise.all([getHealth(), readStatusLog()]);
        doc = statusDoc(report, log.changes);
      } else {
        doc = agentDocFor(path.length > 1 ? path.replace(/\/+$/, "") : path);
      }
      if (!doc) throw new ToolError("There is no Markdown version of that page. Use / to see the list of pages.");
      return { path, canonicalUrl: doc.canonicalUrl || null, language: doc.locale, markdown: doc.markdown };
    },
  },
];

export function buildMcpServer(): McpServer {
  return {
    name: "pasteandsave",
    title: TOOLS_SERVER_TITLE,
    version: TOOLS_VERSION,
    instructions: TOOLS_INSTRUCTIONS,
    tools,
    allowedOrigins: allowedOriginsFor(SITE_URL, process.env.MCP_ALLOWED_ORIGINS),
  };
}
