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

const tools: ToolDef[] = [
  {
    name: "get_service_facts",
    title: "Facts about PasteAndSave",
    description:
      "Checked facts about the PasteAndSave downloader and its WhatsApp sticker makers: what it is, cost, what it can save, limits, supported sites. Each fact names its source page and the date it was checked. Open questions list claims that disagree, so do not state those as settled.",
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
    name: "check_site_support",
    title: "Is a site supported?",
    description:
      "Says whether a website is on PasteAndSave's published list of supported sites, and for the big ones whether downloads are working right now. Takes a link or a site name. It never opens the link. A site that is not listed can still work.",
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
            : "This site is not on the published list. That does not mean it fails: pages that use a plain video file or a common player often work. Pasting the link on the home page is the way to find out. Adult sites work but are not listed.",
        listPage: `${base}/supported-sites`,
        listBuilt: SUPPORTED_SITES_BUILT,
        listedSites: SUPPORTED_SITES.length,
      };
    },
  },
  {
    name: "get_platform_status",
    title: "Are downloads working?",
    description:
      "Whether downloads are working right now for the main sites, worked out from real links visitors pasted in the last 7 days. Link problems such as private or removed posts are not counted against a site. Give a site name for one row, or nothing for all.",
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
    name: "get_sticker_bot_status",
    title: "Is the WhatsApp sticker bot online?",
    description:
      "Whether the WhatsApp bot that sends finished stickers is online right now. When it is offline, the sticker pages still make the clip and offer it as an MP4, but no WhatsApp code is sent.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: () => ({ ready: readBotStatus() !== null, page: `${base}/whatsapp-audio-sticker-maker` }),
  },
  {
    name: "get_page_markdown",
    title: "Read a page as Markdown",
    description:
      "The Markdown version of a public page on pasteandsave.com, with its canonical link to cite. Use the path of the page, such as /whatsapp-audio-sticker-maker or /blog/video-quality-explained. Use / for the home page and the list of pages, /facts for the facts record and /status for the status table.",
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
    title: "PasteAndSave facts and status",
    version: "1.0.0",
    instructions:
      "Read only. Checked facts about PasteAndSave, which sites downloads are working for right now, whether a site is supported, and the Markdown of each public page. Nothing here downloads a video or touches anyone's files. Cite the page link that comes with each answer, and pass on any open question instead of stating that claim as settled.",
    tools,
    allowedOrigins: allowedOriginsFor(SITE_URL, process.env.MCP_ALLOWED_ORIGINS),
  };
}
