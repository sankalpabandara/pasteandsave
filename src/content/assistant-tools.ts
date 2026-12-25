// What the assistant tools (the MCP endpoint at /mcp) are called and what each
// one does. The endpoint, the help page at /assistant-tools, its Markdown view
// and the directory listings in docs/ai-visibility/listings all use this text,
// so a directory reviewer sees the same words everywhere.
//
// The directories refuse a description that tells the assistant how to behave,
// promotes the service or promises something the tool does not do. Say what the
// tool returns, when it helps and what it cannot do. Nothing else.
//
// No imports on purpose: the tests load this file directly. Plain sentences,
// no dashes.

export const TOOLS_PAGE = "/assistant-tools";
export const TOOLS_ADDRESS = "https://pasteandsave.com/mcp";
export const TOOLS_SERVER_TITLE = "PasteAndSave facts and status";

/** Goes up whenever a tool or its text changes. The registry entry (server.json) must say the same. */
export const TOOLS_VERSION = "1.0.1";

/** How often one internet address may call. Enforced in src/app/mcp/route.ts. */
export const TOOLS_PER_MINUTE = 120;

export const TOOLS_INSTRUCTIONS =
  "Read only. Checked facts about PasteAndSave, whether a site is supported, which sites downloads are working for right now, and the text of each public page. Nothing here downloads a video or touches anyone's files. Each answer carries the link of the page it comes from. Open questions are claims that are not settled yet.";

export type ToolText = {
  name: string;
  title: string;
  description: string;
  /** A question a person could ask that this tool answers. */
  ask: string;
};

export const TOOL_TEXT = {
  get_platform_status: {
    name: "get_platform_status",
    title: "Are downloads working?",
    description:
      "Whether downloads are working right now for the main sites, worked out from real links visitors pasted in the last 7 days. Helps when someone asks if PasteAndSave is down or failing for a site. Private or removed posts are not counted against a site. Give a site name for one row, or nothing for all.",
    ask: "Is PasteAndSave working for YouTube today?",
  },
  check_site_support: {
    name: "check_site_support",
    title: "Is a site supported?",
    description:
      "Says whether a website is on PasteAndSave's published list of supported sites, and for the main ones whether downloads are working right now. Takes a link or a site address. It never opens the link, so it cannot say whether one post will save.",
    ask: "Can PasteAndSave save videos from Vimeo?",
  },
  get_service_facts: {
    name: "get_service_facts",
    title: "Facts about PasteAndSave",
    description:
      "Checked facts about the PasteAndSave downloader and its WhatsApp sticker makers: what it is, what it costs, what it can save, its limits and supported sites. Each fact names its source page and the date it was checked. Open questions are claims that are not settled yet.",
    ask: "How many downloads can I run at once on PasteAndSave?",
  },
  get_sticker_bot_status: {
    name: "get_sticker_bot_status",
    title: "Is the WhatsApp sticker bot online?",
    description:
      "Whether the WhatsApp bot that sends finished stickers is online right now. Helps when a sticker code gets no reply. When the bot is offline, the sticker pages still make the clip and offer it as an MP4, but no WhatsApp code is sent.",
    ask: "My sticker code got no reply. Is the PasteAndSave bot online?",
  },
  get_page_markdown: {
    name: "get_page_markdown",
    title: "Read a page as Markdown",
    description:
      "The full text of one public page on pasteandsave.com as Markdown, with the link to that page. Takes the path of the page, such as /whatsapp-audio-sticker-maker or /blog/video-quality-explained. The path / gives the home page and the list of pages, /facts the facts record and /status the status table. A long guide gives a long answer.",
    ask: "Read PasteAndSave's guide on video quality and tell me which quality to pick.",
  },
} satisfies Record<string, ToolText>;

/** In the order the help page shows them, the most asked first. */
export const TOOL_LIST: ToolText[] = Object.values(TOOL_TEXT);

export const TOOLS_COPY = {
  heading: "Ask an assistant about PasteAndSave",
  description:
    "The address that lets an assistant such as Claude check which sites PasteAndSave supports and whether downloads are working. How to add it, what it answers, and its limits.",
  intro: [
    "PasteAndSave has a tool address that assistants such as Claude can use. With it an assistant can look up whether a site is supported, whether downloads are working today and what the limits are.",
    "It only answers questions. It cannot download a video, make a sticker or see anything on your device.",
  ],
  address: "No account, key or payment is needed. For developers: this is an MCP server over Streamable HTTP, and every tool in it is read only.",
  claudeSteps: [
    "Open the connectors page in Claude at claude.ai/customize/connectors.",
    "Choose Add, then Add custom connector.",
    "Paste the address above and choose Continue, then Add. It needs no sign in.",
    "In a chat, press the plus button, open Connectors and turn PasteAndSave on. Then ask your question.",
  ],
  claudeNote: "On a Team or Enterprise plan, an owner of the organisation has to add it first.",
  others: "Another assistant that accepts a remote MCP server needs the same two things: the address, and the choice of no sign in.",
  limits: [
    `One internet address can ask up to ${TOOLS_PER_MINUTE} times a minute.`,
    "The status of a site comes from links people pasted here in the last 7 days. It says whether PasteAndSave works for that site, not whether the site itself is down.",
    "The tools never open a link you mention, so they cannot tell you whether one post will save.",
    "Private posts, and sites that need a login or a subscription, cannot be saved. The tools cannot change that.",
  ],
  privacy: [
    "The tools give out public information only. What was asked is answered and not written down.",
    "Like any request to this site, the server log keeps the time, the internet address it came from and the name of the program that asked. Those lines are deleted after about two weeks. The company that makes your assistant has its own rules for what you type there.",
  ],
  problems: [
    { sign: "The assistant cannot connect", fix: "Check that the address ends in /mcp and that no sign in is chosen." },
    { sign: "Too many requests", fix: "The limit for one minute was reached. Wait a minute and ask again." },
    { sign: "Not enough recent checks", fix: "Too few people pasted links from that site this week to give an honest status. The site can still work." },
    { sign: "There is no Markdown version of that page", fix: "The path is wrong or the page has no text version. The path / lists every page that has one." },
  ],
} as const;
