import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adPolicy } from "@/lib/ad-policy";
import { countryOf } from "@/lib/geoip";
import { clientIp } from "@/lib/rate-limit";
import { classifyBot } from "@/lib/ai-reach";
import { logCrawl } from "@/lib/crawl-log";
import { pageWithAgentView } from "@/lib/agent-view";
import { isVerifiedAutoAgent, warmAgentLists } from "@/lib/agent-ips";
import { agentPath, negotiate } from "@/lib/negotiate";
import {
  DEFAULT_LOCALE,
  LANG_COOKIE,
  isBot,
  isLocale,
  isTranslatedPath,
  localePath,
  pickLocale,
  splitLocalePath,
  type Locale,
} from "@/lib/i18n";

// Issues a fresh nonce per request and builds the Content-Security-Policy
// around it, so script-src no longer needs 'unsafe-inline'.
//
// 'unsafe-inline' tells the browser to run any inline script it finds, which
// is exactly what an injected one would be. A nonce inverts that: only scripts
// carrying this request's random value run, and an attacker cannot guess a
// value that is generated after their payload was written.
//
// Next adds the nonce to its own hydration scripts when it sees one in the
// policy. Ours are passed it explicitly through the header read in the layout.
//
// The policy lives here rather than in next.config because a nonce has to
// change per request and the config headers are fixed at build time.
//
// This file is proxy.ts, not middleware.ts: Next 16 renamed the convention and
// warns on the old name. Same behaviour, current spelling.

const AD_DOMAINS = (process.env.AD_NETWORK_DOMAINS || "")
  .split(/[\s,]+/)
  .map((d) => d.trim())
  .filter(Boolean);

const isDev = process.env.NODE_ENV !== "production";

const YEAR_SECONDS = 365 * 24 * 60 * 60;

// Pages with an agent view (see src/lib/agent-view.ts) can answer with HTML or
// Markdown at the same address. The decision is made here, from the Accept
// header; the Markdown itself is served by /agent/[[...path]], reached by a
// beforeFiles rewrite in next.config.ts that matches the x-agent-view header
// this file sets. Never NextResponse.rewrite: see the note in next.config.ts.
//
// Handing Markdown to a verified agent that states no preference is off until
// AGENT_AUTO_VIEW=1. Its address lists are fetched ahead of the first request.
const AUTO_AGENT_VIEW = process.env.AGENT_AUTO_VIEW === "1";
if (AUTO_AGENT_VIEW) void warmAgentLists();

/** A page read by a client, as opposed to the router fetching data for one. */
function isDocumentRead(request: NextRequest): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  return !request.headers.get("rsc") && !request.headers.get("next-router-prefetch");
}

function alternateLink(page: string): string {
  return `<${agentPath(page)}>; rel="alternate"; type="text/markdown"`;
}

function notAcceptable(page: string): NextResponse {
  return new NextResponse(
    `406 Not Acceptable\n\nThis page is available as text/html and as text/markdown. Its Markdown version is at ${agentPath(page)}.\n`,
    {
      status: 406,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        Vary: "Accept",
        Link: alternateLink(page),
        "Cache-Control": "no-store",
      },
    },
  );
}

/** A page load typed or clicked by a person, as opposed to the router fetching data for one. */
function isPageLoad(request: NextRequest): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (request.headers.get("rsc") || request.headers.get("next-router-prefetch")) return false;
  const dest = request.headers.get("sec-fetch-dest");
  if (dest) return dest === "document";
  return (request.headers.get("accept") ?? "").includes("text/html");
}

/**
 * The language a visitor arriving at an English address should see: the one
 * they chose before (the cookie), or for a first visit the one their country
 * speaks. Search engine bots always get English, so every language stays
 * reachable by its own address and none hides another.
 */
function wantedLocale(request: NextRequest): { locale: Locale; remember: boolean } {
  const saved = request.cookies.get(LANG_COOKIE)?.value;
  if (isLocale(saved)) return { locale: saved, remember: false };
  // Lets a developer try a country without travelling. Never in production.
  const testCountry = isDev ? request.cookies.get("test-country")?.value : undefined;
  const country = testCountry ?? countryOf(clientIp(request));
  return { locale: pickLocale(country, request.headers.get("accept-language")), remember: true };
}

export function proxy(request: NextRequest) {
  const url = request.nextUrl;
  const { locale: prefixed, rest } = splitLocalePath(url.pathname);

  // English has no prefix, so /en/... is the unprefixed page under another
  // name, and a prefixed address for a page that is English only goes to it.
  if (prefixed === DEFAULT_LOCALE || (prefixed && !isTranslatedPath(rest))) {
    const target = url.clone();
    target.pathname = rest;
    return NextResponse.redirect(target, 308);
  }

  if (!prefixed && isTranslatedPath(url.pathname) && isPageLoad(request) && !isBot(request.headers.get("user-agent"))) {
    const { locale, remember } = wantedLocale(request);
    if (locale !== DEFAULT_LOCALE) {
      const target = url.clone();
      target.pathname = localePath(locale, url.pathname);
      const redirect = NextResponse.redirect(target, 307);
      if (remember) {
        redirect.cookies.set(LANG_COOKIE, locale, { path: "/", maxAge: YEAR_SECONDS, sameSite: "lax" });
      }
      return redirect;
    }
  }

  // Which assistants and search engines read which pages. Only real pages are
  // written down, so a bot name on a made up address fills nothing, and only
  // the bot's name and the path are kept.
  if (isDocumentRead(request) && (url.pathname.startsWith("/agent") || pageWithAgentView(url.pathname))) {
    const bot = classifyBot(request.headers.get("user-agent"));
    if (bot) {
      void logCrawl({
        bot: bot.name,
        kind: bot.kind,
        path: url.pathname.slice(0, 120),
        md: url.pathname.startsWith("/agent") || /markdown/i.test(request.headers.get("accept") ?? ""),
      });
    }
  }

  // Content negotiation for pages with an agent view. Only reads of the page
  // itself take part: the router's data requests, writes, the API, assets and
  // the /agent address (always Markdown) never do.
  const agentPage = isDocumentRead(request) ? pageWithAgentView(url.pathname) : null;
  if (agentPage) {
    const choice = negotiate(request.headers.get("accept"));
    if (choice.kind === "none") return notAcceptable(agentPage);
    const verified =
      !choice.decisive && AUTO_AGENT_VIEW && isVerifiedAutoAgent(request.headers.get("user-agent"), clientIp(request));
    if (choice.kind === "markdown" || verified) {
      const agentHeaders = new Headers(request.headers);
      // "verified" tells the route this was decided from who is asking, not
      // from what was asked for, so it must not be cached or shared.
      agentHeaders.set("x-agent-view", choice.kind === "markdown" ? "negotiated" : "verified");
      return NextResponse.next({ request: { headers: agentHeaders } });
    }
  }

  const nonce = crypto.randomUUID().replace(/-/g, "");
  const path = request.nextUrl.pathname;

  // The hosts in AD_NETWORK_DOMAINS, plus the host of every Adsterra code
  // saved in the admin panel, so a code with a new domain is not blocked.
  const ads = adPolicy();
  const adList = [...new Set([...AD_DOMAINS, ...ads.hosts])];
  const adHosts = adList.length > 0 ? " " + adList.join(" ") : "";

  // Some Adsterra formats cannot sit in a sealed frame, because each one puts
  // itself over or around the whole page: the Social Bar, the Popunder, the
  // Interstitial and the In-Page Push cards. Their scripts run in the page and
  // Adsterra's scripts evaluate strings, so public pages allow eval while any
  // of those codes is saved. The admin area and the API never do, and none of
  // those scripts ever loads there.
  const publicPage = !path.startsWith("/admin") && !path.startsWith("/api");
  const pageEval = ads.pageScripts && publicPage;

  // React's development build uses eval to rebuild stack traces across the
  // server/client boundary, and refuses to start without it. Production never
  // does, so this is the one relaxation and it never ships.
  const devEval = isDev ? " 'unsafe-eval'" : "";

  // The little document that holds one ad banner, and nothing else.
  //
  // Ad networks build their banner by evaluating strings, so their script
  // dies on this policy with an EvalError and the slot stays empty. Allowing
  // eval across the site would give up most of what the policy is for, so for
  // banners it is allowed only in here, where there is no site code and no site data to
  // reach: the page frames this sandboxed, without allow-same-origin, so the
  // document runs in an origin of its own with no cookies, no storage and no
  // credentialed path to the admin API.
  const isAdFrame = path === "/ads/frame";
  const adEval = isAdFrame || pageEval ? " 'unsafe-eval'" : "";

  // Adsterra fetches its creatives from CDN domains it picks and rotates
  // (cdn.show-creative1.com and others), so no host list keeps up. The sealed
  // ad frame, and public pages while the Social Bar is on, may connect and
  // frame any https address. Images already may; scripts still need a nonce.
  const anyHttps = isAdFrame || pageEval;
  const adConnect = anyHttps ? " https:" : adHosts;
  // The Social Bar and the native widget style their ads with Roboto from
  // Google Fonts. Blocked, the ad falls back to a plain font and every view
  // logs a policy error. A stylesheet or a font cannot run code.
  const adStyle = anyHttps ? " https://fonts.googleapis.com" : "";
  const adFont = anyHttps ? " https://fonts.gstatic.com" : "";

  const csp = [
    "default-src 'self'",
    // strict-dynamic lets a script this nonce vouched for load the chunks it
    // needs, without naming every generated filename. Older browsers ignore
    // it and fall back to the host list, which is why 'self' stays.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://www.googletagmanager.com${adHosts}${adEval}${devEval}`,
    // Styles stay permissive. Tailwind and the theme both set style
    // attributes, and an injected stylesheet cannot execute anything.
    "style-src 'self' 'unsafe-inline'" + adStyle,
    "img-src 'self' data: https:",
    // The sound sticker maker previews the video a visitor picks before
    // anything is uploaded, by playing it from a blob: address made from
    // their own file. Media cannot run code.
    "media-src 'self' blob:",
    "font-src 'self' data:" + adFont,
    "connect-src 'self' https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com" +
      adConnect,
    // Banners and native ads live in /ads/frame ('self'); the network frames
    // inside them come from the ad hosts above. A-ADS was dropped on 2026-11-25.
    "frame-src 'self'" + adConnect,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // 'self', not 'none': each ad is rendered in a small same-origin document
    // framed by the page it belongs to, so 'none' blocked the site's own
    // banners. Another site still cannot frame anything here.
    "frame-ancestors 'self'",
  ].join("; ");

  // Passed on the request so the layout can read it and hand it to our own
  // inline scripts, and set on the response for the browser to enforce.
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  // Always set, so a visitor cannot pick a language by sending the header.
  headers.set("x-locale", prefixed ?? DEFAULT_LOCALE);
  // Likewise the agent view marker: only the decision above may set it.
  headers.delete("x-agent-view");

  // /es/tiktok-video-downloader is served by the same page as
  // /tiktok-video-downloader, which reads the language from x-locale. The
  // address itself is mapped by a beforeFiles rewrite in next.config, not
  // here: a rewrite from the proxy is an absolute URL, and in production
  // Next judged it to be another site and fetched it over HTTP, losing the
  // language on the way (see next.config.ts).
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  if (agentPage) {
    // Says where the other form is. Vary: Accept cannot be added here: Next's
    // page template calls res.setHeader("Vary", ...) after the proxy runs and
    // replaces whatever was set (checked on the 16.3 production build). What
    // keeps the two forms apart in a cache is that pages are sent
    // "private, no-store"; the Markdown route and the 406 carry Vary: Accept
    // themselves. A CDN that ignores no-store would need Accept in its key.
    response.headers.append("Link", alternateLink(agentPage));
  }
  return response;
}

export const config = {
  // Static assets and image requests carry no inline scripts and are served
  // in far greater numbers, so they skip this entirely. So do the sticker
  // maker's upload and the Status clip's: a proxy keeps a copy of each request body up to 10 MB and
  // cuts off the rest, which would cut an uploaded video in half.
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|api/sticker/upload|api/sticker/clip|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|zip|txt|xml)$).*)",
      missing: [{ type: "header", key: "next-router-prefetch" }],
    },
    // A language prefix has to be rewritten on prefetches too: without it the
    // router would prefetch /es/..., find no such route, and keep the miss.
    "/:locale(es|pt|id|hi|ar|si)",
    "/:locale(es|pt|id|hi|ar|si)/:path*",
  ],
};
