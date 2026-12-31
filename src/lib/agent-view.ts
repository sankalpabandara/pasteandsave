// The agent view: each public page as plain Markdown, built from the same data
// the HTML page is built from (the platform copy in seo-pages and src/i18n,
// the blog posts, the sticker guides, the supported site list) plus the
// facts record in src/content/facts.ts. Nothing here is written separately,
// so an edit to the source changes both views.
//
// The Markdown always names the canonical human page. That page is what a
// reader should be sent to and what an assistant should cite.

import { CATEGORIES, POSTS, categoryLabel, formatDate, getPost, postsForTool } from "@/lib/blog";
import { readingMinutes } from "@/lib/markdown";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { TOOL_PAGES } from "@/lib/seo-pages";
import { LOCALES, fill, isTranslatedPath, localePath, splitLocalePath, type Locale } from "@/lib/i18n";
import { getDict, localizedTool, toolName } from "@/i18n";
import { SUPPORTED_SITES, SUPPORTED_SITES_BUILT, SUPPORTED_SITES_SOURCE } from "@/lib/supported-sites";
import { sitePaths } from "@/lib/site-paths";
import { agentPath } from "@/lib/negotiate";
import { CODE_MEANING, MIN_CHECKS, STATE_LABEL, type HealthReport, type StatusChange } from "@/lib/platform-health";
import { formatAgo, formatChecked, pct, toolPageFor } from "@/lib/status-text";
import { TOOLS_ADDRESS, TOOLS_COPY, TOOLS_PAGE, TOOL_LIST } from "@/content/assistant-tools";
import {
  CONFLICTS,
  FACTS,
  FACTS_VERIFIED,
  FACT_GROUPS,
  LIVE_SOURCES,
  NEXT_STEP,
  type FactGroup,
} from "@/content/facts";
import {
  AUDIO_STICKER_FAQS,
  AUDIO_STICKER_GUIDE,
  AUDIO_STICKER_HERO,
  AUDIO_STICKER_META,
  AUDIO_STICKER_PATH,
  AUDIO_STICKER_QUICK_STEPS,
  AUDIO_STICKER_SOURCES,
  AUDIO_STICKER_STEPS,
  type GuideSection,
} from "@/content/audio-sticker-guide";
import {
  VOICE_STICKER_FAQS,
  VOICE_STICKER_GUIDE,
  VOICE_STICKER_HERO,
  VOICE_STICKER_META,
  VOICE_STICKER_PATH,
  VOICE_STICKER_QUICK_STEPS,
  VOICE_STICKER_STEPS,
} from "@/content/voice-sticker-guide";
import {
  STATUS_VIDEO_FAQS,
  STATUS_VIDEO_GUIDE,
  STATUS_VIDEO_HERO,
  STATUS_VIDEO_META,
  STATUS_VIDEO_PATH,
  STATUS_VIDEO_STEPS,
} from "@/content/status-video-guide";

const base = SITE_URL.replace(/\/$/, "");

/** An address on this site, absolute, for a path that already carries its language prefix. */
const abs = (path: string) => (path === "/" ? SITE_URL.replace(/\/$/, "") : `${base}${path}`);

export type AgentDoc = {
  markdown: string;
  /** The human page this describes, absolute. Empty for the facts page, which has no twin. */
  canonicalUrl: string;
  locale: Locale;
};

// ---------------------------------------------------------------------------
// Which pages have an agent view

const STICKER_PATHS = [AUDIO_STICKER_PATH, VOICE_STICKER_PATH];

/** English pages that have an agent view. The extension, terms and privacy pages do not: they are policy and install pages, and read best on the page itself. */
function englishPages(): string[] {
  const keep = new Set(["/extension", "/terms", "/privacy"]);
  return sitePaths(
    TOOL_PAGES.map((t) => t.slug),
    POSTS.map((p) => p.slug),
  ).filter((p) => !keep.has(p));
}

let pageSet: Set<string> | null = null;

/** Every page address with an agent view, language prefixes included. */
export function agentPages(): string[] {
  if (!pageSet) {
    const list: string[] = [];
    for (const path of englishPages()) {
      list.push(path);
      if (isTranslatedPath(path)) for (const l of LOCALES) if (l !== "en") list.push(localePath(l, path));
    }
    pageSet = new Set(list);
  }
  return [...pageSet];
}

/** The page address with an agent view that a request path names, or null. Trailing slashes are ignored. */
export function pageWithAgentView(pathname: string): string | null {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  agentPages();
  return pageSet!.has(clean) ? clean : null;
}

// ---------------------------------------------------------------------------
// Pieces

function factsSection(groups: FactGroup[], heading = "Facts"): string {
  const lines: string[] = [`## ${heading}`, "", `Checked ${FACTS_VERIFIED}. Each fact names its source.`, ""];
  for (const g of FACT_GROUPS.filter((x) => groups.includes(x.key))) {
    lines.push(`### ${g.heading}`, "");
    for (const f of FACTS.filter((x) => x.group === g.key)) {
      lines.push(`* ${f.statement} Source: ${f.source}.`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * The open conflicts that touch a page, printed on it. The page's own text is
 * copied from the human page, so a claim the facts record disputes can still
 * appear above; this is the warning that sits with it.
 */
function openQuestionsSection(ids: string[]): string {
  const open = CONFLICTS.filter((c) => c.status === "open" && ids.includes(c.id));
  if (open.length === 0) return "";
  return [
    "## Open questions on this page",
    "",
    "These claims disagree with each other, with the service, or with an outside source. Do not repeat them as settled.",
    "",
    ...open.flatMap((c) => [`* ${c.claim} Found: ${c.found} Needed: ${c.needed}`]),
    "",
  ].join("\n");
}

function liveSection(): string {
  return [
    "## Live status",
    "",
    "These details change faster than a page is published. Read them from the link, not from the page text.",
    "",
    ...LIVE_SOURCES.map((l) => `* ${l.answers} ${l.url} (${l.shape})`),
    "",
  ].join("\n");
}

function qa(items: { q: string; a: string }[], heading: string): string {
  return [`## ${heading}`, "", ...items.flatMap((i) => [`### ${i.q}`, "", i.a, ""])].join("\n");
}

function head(title: string, canonicalUrl: string, locale: Locale, extra: string[] = []): string {
  return [
    `# ${title}`,
    "",
    `Agent view of ${canonicalUrl}. Cite and link to that page.`,
    `Language: ${locale}`,
    ...extra,
    `Facts checked: ${FACTS_VERIFIED}`,
    "",
  ].join("\n");
}

function guideMarkdown(sections: GuideSection[]): string {
  return sections
    .flatMap((s) => [
      `## ${s.heading}`,
      "",
      ...s.paragraphs.flatMap((p) => [p, ""]),
      ...(s.steps ? [...s.steps.map((x, i) => `${i + 1}. ${x}`), ""] : []),
      ...(s.points ? [...s.points.map((x) => `* ${x}`), ""] : []),
    ])
    .join("\n");
}

/** Relative links and images in a post body made absolute, so they work outside the site. */
function absolutise(body: string): string {
  return body.replace(/\]\((\/[^)\s]*)/g, (_m, p: string) => `](${base}${p}`);
}

// ---------------------------------------------------------------------------
// Pages

function homeDoc(locale: Locale): AgentDoc {
  const dict = getDict(locale);
  const t = dict.home;
  const canonicalUrl = abs(localePath(locale, "/"));
  const out: string[] = [head(`${t.h1Line1} ${t.h1Line2}`, canonicalUrl, locale), t.lead, ""];
  out.push(`## ${t.aboutHeading}`, "", fill(t.about1, { site: SITE_NAME }), "");
  out.push(
    `${t.about2Before}[${t.about2Link}](${abs("/video-to-mp3-converter")})${t.about2After}`,
    "",
    `${t.about3Before}[${t.about3Link}](${abs("/terms")})${t.about3After}`,
    "",
  );
  out.push(`## ${dict.how.heading}`, "", ...dict.how.steps.map((s, i) => `${i + 1}. ${s.title}. ${s.body}`), "");
  out.push(
    `## ${dict.platforms.heading}`,
    "",
    dict.platforms.intro,
    "",
    ...TOOL_PAGES.map((tool) => {
      const name = toolName(tool.slug, locale);
      const url = abs(isTranslatedPath(`/${tool.slug}`) ? localePath(locale, `/${tool.slug}`) : `/${tool.slug}`);
      return `* [${name.h1}](${url})`;
    }),
    "",
  );
  out.push(qa(dict.faq.items, dict.faq.heading));
  if (locale === "en") {
    out.push(factsSection(["service", "cost", "eligibility", "limits", "sites"]));
    out.push(openQuestionsSection(["no-limits-wording"]));
    // The first page an assistant reads is the one that says where the live data is.
    out.push(liveSection());
    out.push(`## Next step`, "", `${NEXT_STEP.label}: ${NEXT_STEP.url}`, "");
    out.push(
      "## Pages with an agent view",
      "",
      "Every page below has a Markdown version at the agent address. The first address is the page to cite.",
      "",
      ...agentPages().map((p) => `* ${abs(p)} (agent view: ${abs(agentPath(p))})`),
      "",
      `* Facts record, agent only: ${abs("/agent/facts")}`,
      "",
    );
  } else {
    out.push(
      `## Facts`,
      "",
      `The checked facts, limits and sources are written in English at ${abs("/agent/facts")}.`,
      "",
    );
  }
  return { markdown: out.join("\n"), canonicalUrl, locale };
}

function toolDoc(slug: string, locale: Locale): AgentDoc | null {
  const tool = localizedTool(slug, locale);
  if (!tool) return null;
  const dict = getDict(locale);
  const path = `/${slug}`;
  const canonicalUrl = abs(isTranslatedPath(path) ? localePath(locale, path) : path);
  const out: string[] = [head(tool.h1, canonicalUrl, locale), tool.tagline, ""];
  if (tool.answer) out.push(tool.answer, "");
  out.push(`## ${fill(dict.tool.why, { site: SITE_NAME, name: tool.h1 })}`, "");
  out.push(...tool.features.map((f) => `* ${f.title}. ${f.body}`), "");
  out.push(`## ${tool.stepsHeading}`, "", ...tool.steps.map((s, i) => `${i + 1}. ${s.title}. ${s.body}`), "", tool.deviceNote, "");
  out.push(qa(tool.faqs, dict.tool.faqHeading));
  if (locale === "en") {
    const own = postsForTool(path);
    if (own.length > 0) {
      out.push("## Guides for this downloader", "", ...own.map((p) => `* [${p.title}](${abs(`/blog/${p.slug}`)})`), "");
    }
    out.push(factsSection(["service", "cost", "eligibility", "limits"]));
    out.push(openQuestionsSection(["no-limits-wording"]));
    out.push(`## Next step`, "", `Paste a public ${tool.navLabel} link into the box on ${canonicalUrl}.`, "");
  } else {
    out.push("## Facts", "", `The checked facts, limits and sources are written in English at ${abs("/agent/facts")}.`, "");
  }
  return { markdown: out.join("\n"), canonicalUrl, locale };
}

function stickerDoc(path: string): AgentDoc | null {
  const isAudio = path === AUDIO_STICKER_PATH;
  const hero = isAudio ? AUDIO_STICKER_HERO : VOICE_STICKER_HERO;
  const meta = isAudio ? AUDIO_STICKER_META : VOICE_STICKER_META;
  const quick = isAudio ? AUDIO_STICKER_QUICK_STEPS : VOICE_STICKER_QUICK_STEPS;
  const steps = isAudio ? AUDIO_STICKER_STEPS : VOICE_STICKER_STEPS;
  const guide = isAudio ? AUDIO_STICKER_GUIDE : VOICE_STICKER_GUIDE;
  const faqs = isAudio ? AUDIO_STICKER_FAQS : VOICE_STICKER_FAQS;
  const canonicalUrl = abs(path);
  const out: string[] = [head(hero.h1, canonicalUrl, "en"), hero.tagline, "", meta.description, ""];
  out.push(
    liveSection(),
    "## Quick steps",
    "",
    ...quick.map((s, i) => `${i + 1}. ${s}`),
    "",
    "## In three steps",
    "",
    ...steps.flatMap((s, i) => [`${i + 1}. ${s.title}. ${s.body}`]),
    "",
  );
  out.push(guideMarkdown(guide));
  out.push(qa(faqs, "Questions and answers"));
  out.push(factsSection(["stickers", "cost"], "Facts and limits"));
  out.push(openQuestionsSection(["sound-sticker-rollout", "sticker-delivery"]));
  if (isAudio) {
    out.push("## Sources", "", ...AUDIO_STICKER_SOURCES.map((s) => `* ${s.label}: ${s.href}`), "");
  }
  out.push(
    "## Next step",
    "",
    `Open ${canonicalUrl}, choose a video or paste a link, and check the live status above before telling someone a code will work.`,
    "",
  );
  return { markdown: out.join("\n"), canonicalUrl, locale: "en" };
}

function statusVideoDoc(): AgentDoc {
  const canonicalUrl = abs(STATUS_VIDEO_PATH);
  const out: string[] = [head(STATUS_VIDEO_HERO.h1, canonicalUrl, "en"), STATUS_VIDEO_HERO.tagline, "", STATUS_VIDEO_META.description, ""];
  out.push("## In three steps", "", ...STATUS_VIDEO_STEPS.map((s, i) => `${i + 1}. ${s.title}. ${s.body}`), "");
  out.push(guideMarkdown(STATUS_VIDEO_GUIDE));
  out.push(qa(STATUS_VIDEO_FAQS, "Questions and answers"));
  out.push(
    "## Next step",
    "",
    `Open ${canonicalUrl} on the device that holds the video and choose it there. The work needs a real browser, so an assistant cannot do it for someone.`,
    "",
  );
  return { markdown: out.join("\n"), canonicalUrl, locale: "en" };
}

function blogIndexDoc(): AgentDoc {
  const canonicalUrl = abs("/blog");
  const out: string[] = [
    head("Learn to save any online video", canonicalUrl, "en"),
    "Plain guides on how video downloading works, which quality and format to pick, what the rules are, and what to do when a download fails.",
    "",
  ];
  for (const c of CATEGORIES) {
    out.push(`## ${c.label}`, "", c.blurb, "");
    const list = POSTS.filter((p) => p.category === c.key).sort((a, b) => (a.lesson ?? 99) - (b.lesson ?? 99));
    for (const p of list) {
      out.push(`* [${p.title}](${abs(`/blog/${p.slug}`)}). ${p.excerpt}`);
    }
    out.push("");
  }
  return { markdown: out.join("\n"), canonicalUrl, locale: "en" };
}

function postDoc(slug: string): AgentDoc | null {
  const post = getPost(slug);
  if (!post) return null;
  const canonicalUrl = abs(`/blog/${post.slug}`);
  const out: string[] = [
    head(post.title, canonicalUrl, "en", [
      `Published: ${post.published}`,
      `Updated: ${post.updated}`,
      `Category: ${categoryLabel(post.category)}`,
      `Reading time: ${readingMinutes(post.body)} minutes`,
    ]),
    post.description,
    "",
    absolutise(post.body.trim()),
    "",
  ];
  if (post.faqs.length > 0) out.push(qa(post.faqs, "Frequently asked questions"));
  if (post.tool) out.push("## Related downloader", "", `[${post.tool.label}](${abs(post.tool.href)})`, "");
  out.push(`Written ${formatDate(post.published)}, last updated ${formatDate(post.updated)}.`, "");
  return { markdown: out.join("\n"), canonicalUrl, locale: "en" };
}

function supportedSitesDoc(): AgentDoc {
  const canonicalUrl = abs("/supported-sites");
  const count = SUPPORTED_SITES.length.toLocaleString("en-US");
  const out: string[] = [
    head(`Supported sites: all ${count} sites PasteAndSave can download`, canonicalUrl, "en"),
    `PasteAndSave recognises ${count} sites. The list is generated from the downloader engine (${SUPPORTED_SITES_SOURCE}) and was last rebuilt on ${SUPPORTED_SITES_BUILT}.`,
    "",
    "A site that is not on the list can still work: pages that use a plain video file or a common player often do. The list is a floor, not a ceiling.",
    "",
    "## The sites",
    "",
    ...SUPPORTED_SITES.map((s) => `* ${s}`),
    "",
  ];
  return { markdown: out.join("\n"), canonicalUrl, locale: "en" };
}

/** The help page for the assistant tools. */
function assistantToolsDoc(): AgentDoc {
  const canonicalUrl = abs(TOOLS_PAGE);
  const c = TOOLS_COPY;
  const out: string[] = [
    head(c.heading, canonicalUrl, "en"),
    ...c.intro.flatMap((p) => [p, ""]),
    `To save a video, paste its link on the home page: ${abs("/")}`,
    "",
    "## The address",
    "",
    TOOLS_ADDRESS,
    "",
    c.address,
    "",
    "## How to add it to Claude",
    "",
    ...c.claudeSteps.map((s, i) => `${i + 1}. ${s}`),
    "",
    c.claudeNote,
    "",
    c.others,
    "",
    "## What you can ask",
    "",
    ...TOOL_LIST.flatMap((t) => [`### ${t.ask}`, "", t.description, "", `Tool name: ${t.name}`, ""]),
    "## Limits",
    "",
    ...c.limits.map((l) => `* ${l}`),
    "",
    "## What we keep",
    "",
    ...c.privacy.flatMap((p) => [p, ""]),
    `Privacy policy: ${abs("/privacy")}`,
    "",
    "## If something goes wrong",
    "",
    ...c.problems.map((p) => `* ${p.sign}. ${p.fix}`),
    "",
    `For anything else, including a security problem, the contact address is on the privacy page: ${abs("/privacy")}#contact`,
    "",
  ];
  return { markdown: out.join("\n"), canonicalUrl, locale: "en" };
}

/** The facts record on its own page. It has no human twin, so it names none. */
function factsDoc(): AgentDoc {
  const out: string[] = [
    `# PasteAndSave facts for agents`,
    "",
    `Language: en`,
    `Facts checked: ${FACTS_VERIFIED}`,
    "",
    "Every fact the site's pages rely on, with its source, scope and what should trigger a recheck. Where a fact appears on a page, that page is the one to cite.",
    "",
  ];
  for (const g of FACT_GROUPS) {
    out.push(`## ${g.heading}`, "");
    for (const f of FACTS.filter((x) => x.group === g.key)) {
      out.push(
        `### ${f.id}`,
        "",
        f.statement,
        "",
        `Source: ${f.source}`,
        `Scope: ${f.scope}`,
        `Checked: ${f.verified}`,
        `Recheck when: ${f.refresh}`,
        "",
      );
    }
  }
  out.push(liveSection());
  out.push(
    "## Open questions",
    "",
    "These claims disagree with each other or with the code, and are not repeated as facts until settled.",
    "",
    ...CONFLICTS.filter((c) => c.status === "open").flatMap((c) => [
      `### ${c.id}`,
      "",
      `Claim: ${c.claim}`,
      `Found: ${c.found}`,
      `Needed: ${c.needed}`,
      "",
    ]),
  );
  out.push("## Next step", "", `${NEXT_STEP.label}: ${NEXT_STEP.url}`, "");
  return { markdown: out.join("\n"), canonicalUrl: "", locale: "en" };
}

/**
 * The status page as Markdown. Built from the same report the page and the
 * JSON use, so the three cannot disagree. It takes the report as an argument
 * because reading the event log is asynchronous and this module is not; the
 * route fetches it and passes it in.
 */
export function statusDoc(report: HealthReport, changes: StatusChange[]): AgentDoc {
  const canonicalUrl = abs("/status");
  const rows = [...report.platforms].sort((a, b) => b.week.counted - a.week.counted);
  const out: string[] = [
    `# Is PasteAndSave working today?`,
    "",
    `Agent view of ${canonicalUrl}. Cite and link to that page.`,
    "Language: en",
    `Numbers generated: ${formatChecked(report.generatedAt)}`,
    "",
    "Whether downloads are working for each site right now, worked out from the links visitors pasted into PasteAndSave in the last 7 days. These are real link checks, not synthetic tests.",
    "",
    "## Status by site",
    "",
    "| Site | Status | Success rate, 7 days | Checks, 7 days | Success rate, 24 hours | Last success |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows.map((p) => {
      const tool = toolPageFor(p.slug);
      const name = tool ? `[${p.name}](${abs(`/${tool}`)})` : p.name;
      const enough = p.state !== "no-data";
      return `| ${name} | ${STATE_LABEL[p.state]} | ${enough ? pct(p.week.rate) : "Not enough checks"} | ${p.week.counted} | ${p.day.counted >= 10 ? pct(p.day.rate) : "Not enough checks"} | ${p.lastOkAt ? formatAgo(report.generatedAt, p.lastOkAt) : "None this week"} |`;
    }),
    "",
  ];
  const problems = rows.filter((p) => p.topServiceCode && p.state !== "working" && p.state !== "no-data");
  if (problems.length) {
    out.push("## Current problems", "");
    for (const p of problems) {
      out.push(`* ${p.name}: most common problem is ${CODE_MEANING[p.topServiceCode!] ?? "an error we could not name"}.`);
    }
    out.push("");
  }
  out.push("## Recent changes", "");
  if (changes.length === 0) out.push("No site has changed status since the record began.", "");
  else {
    for (const c of changes.slice(0, 12)) {
      out.push(`* ${formatChecked(c.t)}: ${c.name} went from ${STATE_LABEL[c.from].toLowerCase()} to ${STATE_LABEL[c.to].toLowerCase()}.`);
    }
    out.push("");
  }
  out.push(
    "## How the status is worked out",
    "",
    `* A site needs at least ${MIN_CHECKS} checks in the last 7 days before it gets a status.`,
    "* A check counts for the site when it gave a download list, and against the site when it failed because of the service or the site itself.",
    "* A failure caused by the link is never counted against a site. That covers private posts, removed videos, age restricted videos and links that are not a video.",
    "* A busy last 24 hours (10 or more checks) can lower the status before the week does.",
    "",
    `Machine readable: ${base}/api/status (JSON, open to any origin, cached for 5 minutes).`,
    "",
  );
  return { markdown: out.join("\n"), canonicalUrl, locale: "en" };
}

// ---------------------------------------------------------------------------
// Entry point

/** The agent view of a page address (language prefix included), or null when that page has none. */
export function agentDocFor(pagePath: string): AgentDoc | null {
  if (pagePath === "/facts") return factsDoc();
  // Built from live data, so the route asks statusDoc for it directly.
  if (pagePath === "/status") return null;
  const page = pageWithAgentView(pagePath);
  if (!page) return null;
  const { locale: prefixed, rest } = splitLocalePath(page);
  const locale = prefixed ?? "en";
  if (rest === "/") return homeDoc(locale);
  if (STICKER_PATHS.includes(rest)) return stickerDoc(rest);
  if (rest === STATUS_VIDEO_PATH) return statusVideoDoc();
  if (rest === "/blog") return blogIndexDoc();
  if (rest === "/supported-sites") return supportedSitesDoc();
  if (rest === TOOLS_PAGE) return assistantToolsDoc();
  if (rest.startsWith("/blog/")) return postDoc(rest.slice("/blog/".length));
  return toolDoc(rest.slice(1), locale);
}
