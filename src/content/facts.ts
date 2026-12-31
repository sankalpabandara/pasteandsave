// The facts about PasteAndSave that decide whether it suits someone, kept in
// one place. The agent view (Markdown) is built from this file. The numbers
// are pinned to the code that enforces them by test/agent-view.test.mjs, so a
// limit changed in code fails a test until this file says the same.
//
// Every entry says where it comes from, what it covers, when it was last
// checked and what should trigger a recheck. A claim that could not be
// verified is not listed as a fact: it goes in CONFLICTS with what is needed
// to settle it, and the agent view leaves it out of anything it recommends.
//
// Everything except `internal` is printed on public pages. `internal` names
// the code a number comes from and is never printed. The tests check both.
//
// No imports on purpose: the tests load this file directly. Plain sentences,
// no dashes, like the rest of the site's writing.

export const FACTS_VERIFIED = "2026-12-11";
export const SITE_OWNER = "PasteAndSave site owner";

export type FactGroup = "service" | "cost" | "limits" | "eligibility" | "sites" | "stickers";

export type Fact = {
  id: string;
  group: FactGroup;
  /** The claim, as one or two plain sentences. */
  statement: string;
  /** The public page or document the claim was checked against. */
  source: string;
  /** Which pages or products it covers. */
  scope: string;
  verified: string;
  /** What should make someone recheck it. */
  refresh: string;
  /** Where the number lives in the code. For the tests and the docs, never printed. */
  internal?: string;
};

export const FACT_GROUPS: { key: FactGroup; heading: string }[] = [
  { key: "service", heading: "What it is" },
  { key: "cost", heading: "Cost and accounts" },
  { key: "eligibility", heading: "What it can and cannot save" },
  { key: "limits", heading: "Limits" },
  { key: "sites", heading: "Supported sites" },
  { key: "stickers", heading: "WhatsApp sticker makers" },
];

export const FACTS: Fact[] = [
  {
    id: "service",
    group: "service",
    statement:
      "PasteAndSave is a free website that saves a public video from a link you paste. The video saves as an MP4 file, or only its sound saves as an MP3.",
    source: "https://pasteandsave.com/ (home page copy and FAQ)",
    scope: "All downloader pages",
    verified: FACTS_VERIFIED,
    refresh: "When the downloader or its page copy changes",
  },
  {
    id: "device",
    group: "service",
    statement:
      "It runs in the web browser on iPhone, Android, Windows and Mac. There is nothing to install. A separate browser extension exists but is optional.",
    source: "https://pasteandsave.com/tiktok-video-downloader (device note and FAQ), https://pasteandsave.com/extension",
    scope: "All downloader pages",
    verified: FACTS_VERIFIED,
    refresh: "When the extension is published or withdrawn in a store",
  },
  {
    id: "languages",
    group: "service",
    statement:
      "The home page and the YouTube, TikTok, Instagram and Facebook pages are written in English, Spanish, Portuguese and Indonesian. Every other page is English only.",
    source: "https://pasteandsave.com/ (language links in the footer)",
    scope: "Language of each page",
    verified: FACTS_VERIFIED,
    refresh: "When a language or a translated page is added",
    internal: "src/lib/i18n.ts (LOCALES, TRANSLATED_PATHS)",
  },
  {
    id: "price",
    group: "cost",
    statement:
      "Downloading costs nothing. The price in the page markup is 0 US dollars. The site earns from advertising, so its pages show ads.",
    source: "https://pasteandsave.com/ (offers in the page markup, price 0 USD) and the ad slots on the page",
    scope: "All downloader and sticker pages",
    verified: FACTS_VERIFIED,
    refresh: "If a paid plan is ever added",
  },
  {
    id: "account",
    group: "cost",
    statement: "No account, login or registration is needed to download or to make a sticker.",
    source: "https://pasteandsave.com/ (FAQ: Is this free?)",
    scope: "All downloader and sticker pages",
    verified: FACTS_VERIFIED,
    refresh: "If sign in is ever added",
  },
  {
    id: "public-only",
    group: "eligibility",
    statement:
      "Only public videos can be saved. A private post, or one that needs a login to view, cannot be fetched, because the tool sees what a logged out browser sees.",
    source: "https://pasteandsave.com/tiktok-video-downloader (FAQ: Can I download private TikTok videos?)",
    scope: "All platforms",
    verified: FACTS_VERIFIED,
    refresh: "When the downloader gains any sign in feature",
  },
  {
    id: "formats",
    group: "eligibility",
    statement:
      "Video saves as an MP4 in the best quality the source offers. Audio saves from the Audio tab as MP3 or M4A.",
    source: "https://pasteandsave.com/ (about text and FAQ)",
    scope: "All downloader pages",
    verified: FACTS_VERIFIED,
    refresh: "When the quality list or audio options change",
  },
  {
    id: "permission",
    group: "eligibility",
    statement:
      "The site asks people to download only content they own, have permission to use, or that is licensed for reuse. The Terms of Service set out the rules.",
    source: "https://pasteandsave.com/terms",
    scope: "All pages",
    verified: FACTS_VERIFIED,
    refresh: "When the Terms change",
  },
  {
    id: "rate",
    group: "limits",
    statement:
      "One visitor can start up to 12 download requests a minute and have 2 downloads running at once. A playlist lookup lists at most 25 videos.",
    source: "Enforced by the service itself. These limits are not written on a page, which is why they appear again under open questions.",
    scope: "The downloader",
    verified: FACTS_VERIFIED,
    refresh: "When the limits are changed or written on a page",
    internal: "src/app/api/jobs/route.ts, src/lib/concurrency.ts (MAX_JOBS_PER_VISITOR), src/lib/ytdlp.ts (MAX_PLAYLIST_ITEMS)",
  },
  {
    id: "sites-count",
    group: "sites",
    statement:
      "The downloader recognises 1,079 sites, each named on the supported sites page. The list is generated from the downloader engine (yt-dlp 2026.11.23, built 28 November 2026). A site that is not listed can still work, so the list is a floor.",
    source: "https://pasteandsave.com/supported-sites",
    scope: "The downloader",
    verified: FACTS_VERIFIED,
    refresh: "Each time the downloader engine is updated on the server",
    internal: "src/content/supported-sites.ts",
  },
  {
    id: "status-method",
    group: "sites",
    statement:
      "The status page rates each major site from the link checks visitors ran in the last 7 days. A site needs at least 20 checks to get a status. Failures caused by the link, such as private, removed, age restricted or non video links, are never counted against a site.",
    source: "https://pasteandsave.com/status",
    scope: "The status page and its JSON",
    verified: FACTS_VERIFIED,
    refresh: "When the thresholds or the failure classes change",
    internal: "src/lib/platform-health.ts",
  },
  {
    id: "sticker-what",
    group: "stickers",
    statement:
      "The sticker makers turn a few seconds of a video into an animated WhatsApp sticker and keep its sound with it. The sound is either the clip's own or the visitor's recorded voice. The sticker is delivered by a bot in a WhatsApp group.",
    source: "https://pasteandsave.com/whatsapp-audio-sticker-maker, https://pasteandsave.com/whatsapp-voice-sticker-maker",
    scope: "Both sticker pages",
    verified: FACTS_VERIFIED,
    refresh: "When the delivery method changes",
  },
  {
    id: "sticker-sound-support",
    group: "stickers",
    statement:
      "Whether a finished sticker plays its sound depends on the WhatsApp app of the person who opens it. WhatsApp is rolling sound stickers out in stages, so some people can hear them and some cannot yet.",
    source:
      "https://wabetainfo.com/whatsapp-launches-sound-sticker-messages-on-android-and-ios/ (29 November 2026) and https://pasteandsave.com/whatsapp-audio-sticker-maker",
    scope: "Both sticker pages",
    verified: FACTS_VERIFIED,
    refresh: "Before each republish of the sticker pages, and when WhatsApp announces a full release",
  },
  {
    id: "sticker-length",
    group: "stickers",
    statement: "A sticker clip is from 1 to 10 seconds long. Two to six seconds suits a sticker best.",
    source: "https://pasteandsave.com/whatsapp-audio-sticker-maker (page text and FAQ)",
    scope: "Both sticker pages",
    verified: FACTS_VERIFIED,
    refresh: "When the length limit changes",
    internal: "src/lib/sticker-clip.ts (STICKER_MIN_SECONDS, STICKER_MAX_SECONDS)",
  },
  {
    id: "sticker-upload",
    group: "stickers",
    statement:
      "A video picked from the phone is cut to the chosen seconds on the phone first, and the upload may be up to 80 MB. A dubbing audio file may be up to 8 MB and only its first 11 seconds are used.",
    source: "https://pasteandsave.com/whatsapp-audio-sticker-maker (upload notes)",
    scope: "Both sticker pages",
    verified: FACTS_VERIFIED,
    refresh: "When the upload limits change",
    internal: "src/lib/sticker-clip.ts (STICKER_UPLOAD_MAX_BYTES, DUB_UPLOAD_MAX_BYTES, DUB_MAX_SECONDS)",
  },
  {
    id: "sticker-daily",
    group: "stickers",
    statement:
      "Each visitor can make 5 stickers a day. Past that, the clip is still available as an MP4 so the sticker can be made inside WhatsApp.",
    source: "https://pasteandsave.com/whatsapp-audio-sticker-maker (FAQ: how many stickers can I make)",
    scope: "Both sticker pages",
    verified: FACTS_VERIFIED,
    refresh: "When the daily limit changes",
    internal: "src/lib/sticker-codes.ts (STICKERS_PER_DAY)",
  },
  {
    id: "sticker-code",
    group: "stickers",
    statement:
      "A finished sticker comes with a code that starts with PASTEANDSAVE. The code works once and for one hour. Sending it in the WhatsApp group makes the bot reply with the sticker.",
    source: "https://pasteandsave.com/whatsapp-audio-sticker-maker (page text and FAQ)",
    scope: "Both sticker pages",
    verified: FACTS_VERIFIED,
    refresh: "When the code lifetime changes",
    internal: "src/lib/sticker-codes.ts (STICKER_CODE_TTL_MS)",
  },
  {
    id: "sticker-privacy",
    group: "stickers",
    statement:
      "Everyone in the WhatsApp group can see the phone numbers and stickers posted there. The bot runs on an ordinary WhatsApp number, not an official WhatsApp service, so the group can stop working without warning.",
    source: "https://pasteandsave.com/whatsapp-audio-sticker-maker (section: Sound sticker packs, downloads and group links)",
    scope: "Both sticker pages",
    verified: FACTS_VERIFIED,
    refresh: "When the bot or group arrangement changes",
  },
];

/** Details that change faster than a page can be republished: read them live instead. */
export const LIVE_SOURCES: { id: string; url: string; answers: string; shape: string }[] = [
  {
    id: "platform-status",
    url: "https://pasteandsave.com/api/status",
    answers: "Whether downloads are working for each major site right now, from the last 7 days of real link checks.",
    shape: "JSON: a platforms list with state, successRate7d, checks7d and lastSuccessAt for each site.",
  },
  {
    id: "facts-json",
    url: "https://pasteandsave.com/api/facts",
    answers: "The checked facts with their sources, dates and open questions.",
    shape: "JSON: facts, openQuestions and liveSources. Add ?topic= to read one topic.",
  },
  {
    id: "mcp",
    url: "https://pasteandsave.com/mcp",
    answers: "Read only tools: facts, whether a site is supported, whether downloads work, the sticker bot, and the Markdown of any page.",
    shape: "MCP over Streamable HTTP (2026-07-28 and the older initialize handshake). Send JSON-RPC by POST.",
  },
  {
    id: "openapi",
    url: "https://pasteandsave.com/openapi.json",
    answers: "A description of the public JSON endpoints, for tools that import OpenAPI.",
    shape: "OpenAPI 3.1 JSON.",
  },
  {
    id: "sticker-bot",
    url: "https://pasteandsave.com/api/sticker/status",
    answers: "Whether the WhatsApp bot that sends finished stickers is online right now.",
    shape: "JSON: {\"ready\": true} when it is online, {\"ready\": false} when it is not.",
  },
];

/** Claims that were found to disagree with each other, with the code, or with an outside source, and what settles them. */
export const CONFLICTS: { id: string; claim: string; found: string; needed: string; status: "open" | "resolved" }[] = [
  {
    id: "no-limits-wording",
    claim: "Several downloader pages say the tool has no limits or no download limits.",
    found:
      "The service limits a visitor to 12 download requests a minute and 2 at once, and playlists to 25 videos. No daily cap was found in the code reviewed.",
    needed:
      "The owner confirms the intended wording, for example no daily limit. Until then the agent view states the measured limits and does not repeat no limits.",
    status: "open",
  },
  {
    id: "sticker-delivery",
    claim: "The sticker pages say a bot in a WhatsApp group sends the finished sticker.",
    found: "The bot was logged out on 6 December 2026 and is offline until relinked. The page shows an offline note when it is.",
    needed: "Relink the bot with the owner at the spare phone. Agents should read the live status link, not the page text.",
    status: "open",
  },
  {
    id: "sound-sticker-rollout",
    claim:
      "The sticker pages say WhatsApp started rolling sound stickers out in its Android beta on 25 November 2026, and that they are not for everyone yet.",
    found:
      "WABetaInfo reported on 29 November 2026 that WhatsApp is rolling sound stickers out on Android and iOS, still in stages. The beta only wording on the page may be out of date.",
    needed:
      "The owner rewrites that section after checking WhatsApp's own release notes. Until then the agent view says only that it depends on the viewer's app version.",
    status: "open",
  },
];

/** Where a person goes to act: the one official next step. */
export const NEXT_STEP = {
  label: "Paste a public video link into the box on the home page",
  url: "https://pasteandsave.com/",
};

/**
 * The facts as a program should read them: the public fields only, optionally
 * for one topic, with every open conflict attached so a reader is never handed
 * a disputed claim without the warning. Shared by /api/facts and the MCP tool.
 */
export function factsPayload(topic?: string) {
  const groups = FACT_GROUPS.map((g) => g.key as string);
  const only = topic && topic !== "all" ? topic : null;
  if (only && !groups.includes(only)) return null;
  return {
    verified: FACTS_VERIFIED,
    topics: groups,
    facts: FACTS.filter((f) => !only || f.group === only).map((f) => ({
      id: f.id,
      topic: f.group,
      statement: f.statement,
      source: f.source,
      scope: f.scope,
      verified: f.verified,
      recheckWhen: f.refresh,
    })),
    openQuestions: CONFLICTS.filter((c) => c.status === "open").map((c) => ({
      id: c.id,
      claim: c.claim,
      found: c.found,
      needed: c.needed,
    })),
    liveSources: LIVE_SOURCES.map((l) => ({ id: l.id, url: l.url, answers: l.answers })),
  };
}
