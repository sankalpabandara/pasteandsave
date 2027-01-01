import { execFileSync } from "node:child_process";
import type { NextConfig } from "next";

/**
 * Every language that lives under its own prefix: LOCALES in src/lib/i18n.ts
 * without English. Written out rather than imported, because the tests load
 * this file in plain Node, which cannot resolve an extensionless import;
 * test/i18n.test.mjs fails if the two lists ever differ.
 */
const PREFIXED_LOCALES = "es|pt|id";

/** The commit being built, so the admin panel can say what is live. */
function commit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short=8", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    }).trim();
  } catch {
    return "";
  }
}

const isProd = process.env.NODE_ENV === "production";

// Security headers applied to every response. The strict Content-Security
// Policy is production-only so it doesn't interfere with the dev server's
// hot-reload (which needs eval and websockets).
// Bump on each release so a deploy can be verified from the response headers.
const APP_VERSION = "2026.07.30";

// The Content-Security-Policy is not here. It carries a per-request nonce, so
// it is built in middleware.ts, where a fresh value can be generated for each
// response; anything set in this file is fixed at build time.
//
// Extra hosts an ad network needs before its code can run. The policy here is
// strict on purpose, which means a freshly pasted embed is blocked until its
// domains are listed — and a blocked ad looks identical to a network that is
// not paying, so it is worth setting before wondering why nothing appears.
//
// Space or comma separated, in .env.local, then restart:
//   AD_NETWORK_DOMAINS="https://*.adsterra.com https://*.hilltopads.com"
const adDomains = (process.env.AD_NETWORK_DOMAINS || "")
  .split(/[\s,]+/)
  .map((d) => d.trim())
  .filter(Boolean);
const adHosts = adDomains.length > 0 ? " " + adDomains.join(" ") : "";

const securityHeaders = [
  { key: "X-App-Version", value: APP_VERSION },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  ...(isProd
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  // Where the build output goes, overridable so a deploy can build into a fresh
  // directory and swap it in rather than writing over the copy that is serving.
  // Building in place is what produced "the client reference manifest for route
  // /terms does not exist" after a Next upgrade: leftovers from the previous
  // version sat alongside the new output and the server read both.
  distDir: process.env.NEXT_DIST_DIR || ".next",

  // Written into the code when it is built. Read only by the admin panel.
  env: { SITE_COMMIT: commit(), SITE_BUILT_AT: String(Date.now()) },

  // Produces a self-contained server bundle for easy VPS/Docker deployment.
  output: "standalone",
  poweredByHeader: false,
  // Nothing here uses next/image, but the framework still ships sharp, and
  // sharp carries whatever libvips CVEs are open at the time. Turning
  // optimisation off means the image route never hands a file to libvips, so
  // those advisories cannot apply to this site whatever their state.
  images: { unoptimized: true },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The campaign's film, to watch on the page. A changed film gets a new name.
      {
        source: "/film/:file",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      // The sticker pages let a visitor record their own voice to dub a
      // sticker, so the microphone is allowed there, for the page itself and
      // nothing embedded in it. Every other page keeps it off. Listed after
      // the rule above: where two rules set the same header, the last wins.
      {
        source: "/:path(whatsapp-audio-sticker-maker|whatsapp-voice-sticker-maker)",
        headers: [
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(self), geolocation=(), browsing-topics=()",
          },
        ],
      },
    ];
  },
  // The certificate covers both hostnames, so https://www served the whole
  // site as a second copy. Everything belongs on the apex domain that the
  // canonical tags and sitemap already point at.
  // IndexNow only accepts URLs in the key file's folder or below, so the key
  // must be served from the root (see src/lib/site-paths.ts). beforeFiles, so
  // the [tool] page never sees the request.
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/:key([a-fA-F0-9-]{8,64}).txt", destination: "/indexnow/:key" },
        // A page asked for as Markdown is served by the agent view. proxy.ts
        // decides (Accept header, verified agents) and marks the request; this
        // only carries the decision out. It is a config rewrite for the same
        // reason as the language ones below: a rewrite made inside the proxy
        // is an absolute URL and is fetched over HTTP in production.
        {
          source: "/:path*",
          has: [{ type: "header", key: "x-agent-view", value: "(negotiated|verified)" }],
          destination: "/agent/:path*",
        },
        // /es/tiktok-video-downloader is served by /tiktok-video-downloader.
        // proxy.ts has already read the prefix and set x-locale; it runs
        // before these rewrites, and these are internal by construction.
        //
        // The proxy used to do this rewrite itself, and in production it never
        // stayed internal: Next writes 127.0.0.1 as "localhost" in the proxy's
        // URL but compares against the 127.0.0.1 the server was started on
        // (-H 127.0.0.1), so it fetched the page from itself over HTTP. That
        // second request had no prefix, the proxy set x-locale to en, and
        // every /es, /pt and /id page was English on the live site.
        { source: `/:locale(${PREFIXED_LOCALES})`, destination: "/" },
        { source: `/:locale(${PREFIXED_LOCALES})/:path*`, destination: "/:path*" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.pasteandsave.com" }],
        destination: "https://pasteandsave.com/:path*",
        permanent: true,
      },
      // The short address shown in the campaign's film. Not permanent, so
      // browsers keep asking and it can lead elsewhere one day.
      { source: "/hd", destination: "/whatsapp-status-video-compressor?from=hd", permanent: false },
    ];
  },
};

export default nextConfig;
